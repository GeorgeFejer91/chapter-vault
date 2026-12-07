const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })
export const encode = value => encoder.encode(value)
export const decode = value => decoder.decode(value)
export const MAX_AUDIO = 48 * 1024 * 1024
export const CHUNK_BYTES = 2 * 1024 * 1024
export const CATALOG_BYTES = 256 * 1024
export const VAULT_BLOCK_GROUP = 16
export const AUDIO_TYPES = new Map([
  ['.mp3', 'audio/mpeg'], ['.m4a', 'audio/mp4'], ['.m4b', 'audio/mp4'],
  ['.wav', 'audio/wav'], ['.ogg', 'audio/ogg'], ['.opus', 'audio/ogg'],
  ['.aac', 'audio/aac'], ['.flac', 'audio/flac'],
])
const nonceLength = 12

export function base64(bytes) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  }
  return btoa(binary)
}

export function unbase64(value) {
  return Uint8Array.from(atob(value), character => character.charCodeAt(0))
}

export const newSalt = () => base64(crypto.getRandomValues(new Uint8Array(16)))

export async function deriveKey(password, salt) {
  const saltBytes = unbase64(salt)
  if (saltBytes.length !== 16) throw new Error('Invalid library salt.')
  const material = await crypto.subtle.importKey('raw', encode(password), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', iterations: 600_000, salt: saltBytes },
    material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  )
}

export async function seal(key, purpose, plaintext) {
  const iv = crypto.getRandomValues(new Uint8Array(nonceLength))
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({
    name: 'AES-GCM', iv, additionalData: encode('chapter-vault/v1/' + purpose), tagLength: 128,
  }, key, plaintext))
  const wire = new Uint8Array(iv.length + ciphertext.length)
  wire.set(iv)
  wire.set(ciphertext, iv.length)
  return wire
}

export async function open(key, purpose, wire) {
  const bytes = wire instanceof Uint8Array ? wire : new Uint8Array(wire)
  if (bytes.length < nonceLength + 16) throw new Error('Invalid encrypted data.')
  return crypto.subtle.decrypt({
    name: 'AES-GCM', iv: bytes.subarray(0, nonceLength),
    additionalData: encode('chapter-vault/v1/' + purpose), tagLength: 128,
  }, key, bytes.subarray(nonceLength))
}

export async function wrap(key, purpose, value, paddedLength = 0) {
  const content = encode(JSON.stringify(value))
  if (paddedLength === 0) return base64(await seal(key, purpose, content))
  if (content.length > paddedLength) throw new Error('Encrypted catalog exceeds this format’s capacity.')
  const padded = new Uint8Array(paddedLength).fill(32)
  padded.set(content)
  return base64(await seal(key, purpose, padded))
}

export async function unwrap(key, purpose, ciphertext) {
  return JSON.parse(decode(await open(key, purpose, unbase64(ciphertext))))
}

export function validId(id) {
  return typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id)
}

export function validateCatalog(catalog) {
  const ids = new Set()
  const checkId = id => {
    if (!validId(id) || ids.has(id)) throw new Error('Invalid or duplicate catalog identifier.')
    ids.add(id)
  }
  const checkText = value => {
    if (typeof value !== 'string' || value.length > 1024) throw new Error('Invalid catalog title.')
  }
  if (![1, 2].includes(catalog?.version) || !Array.isArray(catalog.books)) throw new Error('Unsupported catalog.')
  for (const book of catalog.books) {
    checkId(book.id)
    checkText(book.title)
    checkText(book.author)
    if (!Array.isArray(book.tracks)) throw new Error('Invalid track list.')
    for (const track of book.tracks) {
      checkId(track.id)
      checkText(track.title)
      checkText(track.filename)
      if (![...AUDIO_TYPES.values()].includes(track.type)) throw new Error('Unsupported audio type.')
      if (catalog.version === 2 || track.stream) {
        const { length, blocks } = track.stream || {}
        if (!Number.isSafeInteger(length) || length < 1 || length > MAX_AUDIO ||
            !Array.isArray(blocks) || blocks.length !== Math.ceil(length / CHUNK_BYTES)) {
          throw new Error('Invalid encrypted media index.')
        }
        for (const id of blocks) checkId(id)
      }
    }
  }
  return catalog
}
