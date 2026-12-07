import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { CATALOG_BYTES, CHUNK_BYTES, VAULT_BLOCK_GROUP, unbase64, validId } from '../site/crypto.js'

process.chdir(fileURLToPath(new URL('../', import.meta.url)))
const dist = resolve('dist')
await rm(dist, { force: true, recursive: true })
await mkdir(dist)

const shell = ['./', 'index.html', 'app.js', 'crypto.js', 'rss.js', 'store.js', 'stream.js', 'measure.js',
  'style.css', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png']
for (const name of shell.slice(1)) await cp('site/' + name, resolve(dist, name))
const pretext = 'node_modules/@chenglou/pretext'
await mkdir(resolve(dist, 'vendor'), { recursive: true })
await cp(pretext + '/dist', resolve(dist, 'vendor/pretext'), {
  recursive: true,
  filter: async source => (await stat(source)).isDirectory() || source.endsWith('.js'),
})
await cp(pretext + '/LICENSE', resolve(dist, 'vendor/pretext/LICENSE'))
for (const path of await readdir(resolve(dist, 'vendor/pretext'), { recursive: true, withFileTypes: true })) {
  if (path.isFile() && path.name.endsWith('.js')) {
    shell.push(path.parentPath.slice(dist.length + 1).replaceAll('\\', '/') + '/' + path.name)
  }
}
shell.sort()
const hash = createHash('sha256')
for (const name of shell) hash.update(await readFile(resolve(dist, name === './' ? 'index.html' : name)))
await build({
  entryPoints: ['site/sw.js'],
  outfile: resolve(dist, 'sw.js'),
  bundle: true,
  format: 'iife',
  target: 'es2022',
  define: { BUILD: JSON.stringify(hash.digest('hex').slice(0, 16)), SHELL: JSON.stringify(shell) },
})
await writeFile(resolve(dist, '.nojekyll'), '')

const catalog = await readFile('site/vault/catalog.json', 'utf8').catch(error => {
  if (error.code !== 'ENOENT') throw error
  return null
})
if (catalog) {
  const envelope = JSON.parse(catalog)
  const cipherLength = unbase64(envelope.ciphertext).length
  if (Object.keys(envelope).sort().join() !== 'ciphertext,salt,version' ||
      ![1, 2].includes(envelope.version) || unbase64(envelope.salt).length !== 16 ||
      cipherLength < 28 || (envelope.version === 2 && cipherLength !== CATALOG_BYTES + 28)) {
    throw new Error('Invalid encrypted vault envelope.')
  }
  await mkdir(resolve(dist, 'vault/media'), { recursive: true })
  await writeFile(resolve(dist, 'vault/catalog.json'), catalog)
  const files = await readdir('site/vault/media', { withFileTypes: true })
  if (envelope.version === 2 && files.length % VAULT_BLOCK_GROUP !== 0) throw new Error('Invalid media padding group.')
  for (const entry of files) {
    if (!entry.isFile() || !entry.name.endsWith('.bin') || !validId(entry.name.slice(0, -4))) {
      throw new Error('Unexpected file in encrypted media directory.')
    }
    const asset = 'site/vault/media/' + entry.name
    if (envelope.version === 2 && (await stat(asset)).size !== CHUNK_BYTES + 28) throw new Error('Invalid media block size.')
    await cp(asset, resolve(dist, 'vault/media', entry.name))
  }
}
console.log('Built Chapter Vault' + (catalog ? ' with encrypted catalog.' : '.'))
