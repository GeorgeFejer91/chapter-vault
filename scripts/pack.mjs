import { readFile, readdir, stat, mkdir, writeFile, rename, mkdtemp, rm } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { text } from 'node:stream/consumers'
import { AUDIO_TYPES, CATALOG_BYTES, CHUNK_BYTES, MAX_AUDIO, VAULT_BLOCK_GROUP, deriveKey, newSalt, seal, wrap, unwrap, validateCatalog } from '../site/crypto.js'
import { chunkPurpose } from '../site/stream.js'

async function pack() {
  const [configFile, output = 'site/vault', previousCatalog] = process.argv.slice(2)
  if (!configFile || process.stdin.isTTY) {
    throw new Error('Pipe the vault passphrase to node scripts/pack.mjs <config.json> [output-folder] [previous-catalog.json].')
  }
  const password = (await text(process.stdin)).replace(/\r?\n$/, '')
  if (!password || password.length > 1024) throw new Error('Enter a passphrase up to 1024 characters.')
  const config = JSON.parse((await readFile(configFile, 'utf8')).replace(/^\uFEFF/, ''))
  if (!Array.isArray(config.books) || config.books.length === 0) throw new Error('Supply at least one book.')
  const base = path.dirname(path.resolve(configFile))
  const previous = previousCatalog && JSON.parse(await readFile(previousCatalog, 'utf8'))
  const salt = previous ? previous.salt : newSalt()
  const key = await deriveKey(password, salt)
  const priorBooks = previous ? validateCatalog(await unwrap(key, 'catalog', previous.ciphertext)).books : []

  const target = path.resolve(output)
  const existing = await stat(target).catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  if (existing) throw new Error('The output already exists. Pack into a fresh directory.')
  await mkdir(path.dirname(target), { recursive: true })
  const temporary = await mkdtemp(path.join(path.dirname(target), '.packing-'))
  try {
    await mkdir(path.join(temporary, 'media'))
    const books = []
    let blockCount = 0
    const writeBlock = async (id, purpose, plaintext) => {
      const ciphertext = await seal(key, purpose, plaintext)
      await writeFile(path.join(temporary, 'media', id + '.bin'), ciphertext, { flag: 'wx' })
      blockCount++
    }
    for (const book of config.books) {
      const author = book.author ?? ''
      const priorBook = priorBooks.find(previous => previous.title === book.title && previous.author === author)
      const directory = path.resolve(base, book.directory)
      const entries = book.files ?? (await readdir(directory, { withFileTypes: true }))
        .filter(entry => entry.isFile() && AUDIO_TYPES.has(path.extname(entry.name).toLowerCase()))
        .map(entry => entry.name).sort(new Intl.Collator('en', { numeric: true }).compare)
      if (!entries.length) throw new Error('Each book must contain at least one supported audio file.')
      const tracks = []
      const names = new Set()
      for (const entry of entries) {
        const name = typeof entry === 'string' ? entry : entry.file
        const title = typeof entry === 'string' ? path.parse(entry).name : entry.title
        if (path.basename(name) !== name || /[/\\]/.test(name) || names.has(name)) {
          throw new Error('Use each track filename once and keep it in the book directory.')
        }
        names.add(name)
        const source = path.join(directory, name)
        const type = AUDIO_TYPES.get(path.extname(name).toLowerCase())
        const file = await stat(source)
        if (!type || !file.isFile() || !file.size || file.size > MAX_AUDIO) {
          throw new Error('Each track must be a nonempty supported audio file no larger than 48 MiB.')
        }
        const audio = await readFile(source)
        const sha256 = createHash('sha256').update(audio).digest('hex')
        const prior = priorBook?.tracks.find(track => track.filename === name && track.sha256 === sha256)
        const id = prior?.id ?? crypto.randomUUID()
        const blocks = []
        for (let offset = 0; offset < audio.length; offset += CHUNK_BYTES) {
          const blockId = crypto.randomUUID()
          const padded = new Uint8Array(CHUNK_BYTES)
          padded.set(audio.subarray(offset, offset + CHUNK_BYTES))
          await writeBlock(blockId, chunkPurpose(id, blocks.length, blockId), padded)
          blocks.push(blockId)
        }
        tracks.push({ id, title, filename: name, type, sha256, stream: { length: audio.length, blocks } })
      }
      books.push({ id: priorBook?.id ?? crypto.randomUUID(), title: book.title, author, tracks })
    }
    while (blockCount % VAULT_BLOCK_GROUP !== 0) {
      const id = crypto.randomUUID()
      await writeBlock(id, 'padding:' + id, new Uint8Array(CHUNK_BYTES))
    }
    const catalog = validateCatalog({ version: 2, books })
    const ciphertext = await wrap(key, 'catalog', catalog, CATALOG_BYTES)
    await writeFile(path.join(temporary, 'catalog.json'), JSON.stringify({ version: 2, salt, ciphertext }) + '\n')
    await rename(temporary, target)
    console.log('Encrypted ' + books.length + ' book(s) in ' + target)
  } finally {
    await rm(temporary, { recursive: true, force: true })
  }
}

pack().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
