import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseRange, rangeBody } from '../site/stream.js'

test('media byte ranges cover seeks, suffixes, and Safari probes', () => {
  assert.deepEqual(parseRange(null, 10), { start: 0, end: 9, partial: false })
  assert.deepEqual(parseRange('bytes=0-1', 10), { start: 0, end: 1, partial: true })
  assert.deepEqual(parseRange('bytes=7-', 10), { start: 7, end: 9, partial: true })
  assert.deepEqual(parseRange('bytes=-3', 10), { start: 7, end: 9, partial: true })
  assert.deepEqual(parseRange('bytes=1-999', 10), { start: 1, end: 9, partial: true })
  for (const range of ['bytes=-0', 'bytes=10-', 'bytes=8-5', 'bytes=1-2,4-5', 'other=2-4']) {
    assert.equal(parseRange(range, 10), null)
  }
})

test('a range crossing a chunk boundary reads only the needed chunks', async () => {
  const reads = []
  const body = rangeBody({ start: 3, end: 5 }, 4, async index => {
    reads.push(index)
    return Uint8Array.of(index * 4, index * 4 + 1, index * 4 + 2, index * 4 + 3)
  })
  assert.deepEqual(Array.from(new Uint8Array(await new Response(body).arrayBuffer())), [3, 4, 5])
  assert.deepEqual(reads, [0, 1])
})
