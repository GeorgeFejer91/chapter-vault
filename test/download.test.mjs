import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fetchBytes } from '../site/rss.js'

test('download limits apply to decoded bytes when HTTP compression adds framing', async () => {
  const body = Uint8Array.of(1, 2, 3)
  const compressedHeaders = { 'content-encoding': 'gzip', 'content-length': '23' }
  assert.deepEqual(await fetchBytes(new Response(body, { headers: compressedHeaders }), 3), body)
  await assert.rejects(() => fetchBytes(new Response(body, { headers: compressedHeaders }), 2))
})
