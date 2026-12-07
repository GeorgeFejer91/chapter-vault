import { test } from 'node:test'
import assert from 'node:assert/strict'
import { encode, newSalt, deriveKey, seal, open, wrap, unwrap } from '../site/crypto.js'

test('encrypted catalog and media round trip with their associated context', async () => {
  const salt = newSalt()
  const key = await deriveKey('test passphrase with plenty of characters', salt)
  const data = encode('Chapter 1: a private title')
  const ciphertext = await seal(key, 'media:test-chapter', data)
  const second = await seal(key, 'media:test-chapter', data)
  assert.notDeepEqual(second, ciphertext)
  assert.equal(Buffer.from(ciphertext).includes(Buffer.from(data)), false)
  assert.deepEqual(new Uint8Array(await open(key, 'media:test-chapter', ciphertext)), data)
  await assert.rejects(open(key, 'media:different-chapter', ciphertext))
  const catalog = { version: 1, books: [] }
  assert.deepEqual(await unwrap(key, 'catalog', await wrap(key, 'catalog', catalog)), catalog)
})

test('wrong password and modified ciphertext fail authentication', async () => {
  const salt = newSalt()
  const key = await deriveKey('a valid test password for encryption', salt)
  const wrong = await deriveKey('a different test password completely', salt)
  const encrypted = await seal(key, 'catalog', encode('private'))
  await assert.rejects(open(wrong, 'catalog', encrypted))
  encrypted[encrypted.length - 1] ^= 1
  await assert.rejects(open(key, 'catalog', encrypted))
})
