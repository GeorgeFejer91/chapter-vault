import { CHUNK_BYTES, open } from './crypto.js'
import { fetchBytes } from './rss.js'

export function parseRange(header, length) {
  if (header === null) return { start: 0, end: length - 1, partial: false }
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim())
  if (!match || (!match[1] && !match[2])) return null
  const start = match[1] ? Number(match[1]) : Math.max(0, length - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(Number(match[2]), length - 1) : length - 1
  if (!Number.isSafeInteger(start) || start >= length || end < start) return null
  return { start, end, partial: true }
}

export function rangeBody(range, blockSize, readBlock, finish = () => {}) {
  let position = range.start
  return new ReadableStream({
    async pull(controller) {
      try {
        const index = Math.floor(position / blockSize)
        const offset = position % blockSize
        const count = Math.min(range.end - position + 1, blockSize - offset)
        const block = await readBlock(index)
        if (block.length !== blockSize) throw new Error('Invalid media block.')
        controller.enqueue(block.subarray(offset, offset + count))
        position += count
        if (position > range.end) {
          controller.close()
          finish()
        }
      } catch (error) {
        controller.error(error)
        finish()
      }
    },
    cancel() { finish() },
  })
}

export function chunkPurpose(trackId, index, blockId) {
  return 'chunk:' + trackId + ':' + index + ':' + blockId
}

export async function readChunk(key, track, index, base, signal) {
  const id = track.stream.blocks[index]
  if (!id) throw new Error('Media block is missing.')
  const response = await fetch(new URL('media/' + id + '.bin', base), {
    credentials: 'omit',
    signal: AbortSignal.any([signal, AbortSignal.timeout(45_000)]),
  })
  const wire = await fetchBytes(response, CHUNK_BYTES + 28)
  if (wire.length !== CHUNK_BYTES + 28) throw new Error('Invalid encrypted block size.')
  return new Uint8Array(await open(key, chunkPurpose(track.id, index, id), wire))
}
