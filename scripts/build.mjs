import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { unbase64, validId } from '../site/crypto.js'

process.chdir(fileURLToPath(new URL('../', import.meta.url)))
const dist = resolve('dist')
await rm(dist, { force: true, recursive: true })
await mkdir(dist)

const shell = ['./', 'index.html', 'app.js', 'crypto.js', 'rss.js', 'store.js', 'measure.js',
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
const worker = await readFile('site/sw.js', 'utf8')
await writeFile(resolve(dist, 'sw.js'),
  'const BUILD = ' + JSON.stringify(hash.digest('hex').slice(0, 16)) + '\n' +
  'const SHELL = ' + JSON.stringify(shell) + '\n' + worker,
)
await writeFile(resolve(dist, '.nojekyll'), '')

const catalog = await readFile('site/vault/catalog.json', 'utf8').catch(error => {
  if (error.code !== 'ENOENT') throw error
  return null
})
if (catalog) {
  const envelope = JSON.parse(catalog)
  if (Object.keys(envelope).sort().join() !== 'ciphertext,salt,version' ||
      envelope.version !== 1 || unbase64(envelope.salt).length !== 16 ||
      unbase64(envelope.ciphertext).length < 28) throw new Error('Invalid encrypted vault envelope.')
  await mkdir(resolve(dist, 'vault/media'), { recursive: true })
  await writeFile(resolve(dist, 'vault/catalog.json'), catalog)
  for (const entry of await readdir('site/vault/media', { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.bin') || !validId(entry.name.slice(0, -4))) {
      throw new Error('Unexpected file in encrypted media directory.')
    }
    await cp('site/vault/media/' + entry.name, resolve(dist, 'vault/media', entry.name))
  }
}
console.log('Built Chapter Vault' + (catalog ? ' with encrypted catalog.' : '.'))
