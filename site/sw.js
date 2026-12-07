import { CHUNK_BYTES, validId } from './crypto.js'
import { parseRange, rangeBody, readChunk } from './stream.js'

const scope = self.registration.scope
const prefix = 'chapter-vault-shell:' + scope + ':'
const cacheName = prefix + BUILD
const urls = new Set(SHELL.map(file => new URL(file, scope).href))
const index = new URL('index.html', scope).href
const playPath = new URL('play/', scope).href
const vault = new URL('vault/', scope)
const registered = new Map()

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName)
    await Promise.all([...urls].map(async url => {
      const versioned = new URL(url)
      versioned.searchParams.set('build', BUILD)
      const response = await fetch(versioned, { cache: 'reload' })
      if (!response.ok) throw new Error('Could not cache the updated app.')
      await cache.put(url, response)
    }))
    await self.skipWaiting()
  })())
})
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys()
    await Promise.all(names.filter(name => name.startsWith(prefix) && name !== cacheName)
      .map(name => caches.delete(name)))
    await self.clients.claim()
  })())
})

self.addEventListener('message', event => {
  const { kind, token } = event.data || {}
  const client = event.source
  if (!validId(token) || client?.type !== 'window' || !client.url.startsWith(scope)) return
  if (kind === 'stream-register') {
    registered.set(token, { clientId: client.id, jobs: new Set() })
    event.ports[0]?.postMessage(true)
  } else if (kind === 'stream-close') {
    const active = registered.get(token)
    if (active?.clientId !== client.id) return
    for (const job of active.jobs) job.abort()
    registered.delete(token)
  }
})

async function askClient(client, token) {
  const { port1, port2 } = new MessageChannel()
  try {
    return await new Promise(resolve => {
      const timer = setTimeout(() => resolve(null), 3000)
      port1.onmessage = event => {
        clearTimeout(timer)
        resolve(event.data)
      }
      client.postMessage({ kind: 'stream-describe', token }, [port2])
    })
  } finally { port1.close() }
}

async function serveAudio(event, token) {
  const active = registered.get(token)
  if (active && event.clientId && active.clientId !== event.clientId) return new Response(null, { status: 404 })
  const clientId = event.clientId || active?.clientId
  const client = clientId && await self.clients.get(clientId)
  if (!client || !client.url.startsWith(scope)) return new Response(null, { status: 404 })
  const answer = await askClient(client, token)
  if (!answer?.track || !answer?.key) return new Response(null, { status: 404 })
  const { track, key } = answer
  const length = track.stream.length
  const range = parseRange(event.request.headers.get('range'), length)
  const headers = { 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', 'Content-Type': track.type }
  if (!range) return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': 'bytes */' + length } })
  headers['Content-Length'] = String(range.end - range.start + 1)
  if (range.partial) headers['Content-Range'] = 'bytes ' + range.start + '-' + range.end + '/' + length
  const binding = registered.get(token) ?? { clientId, jobs: new Set() }
  registered.set(token, binding)
  const job = new AbortController()
  binding.jobs.add(job)
  const signal = AbortSignal.any([event.request.signal, job.signal])
  const body = event.request.method === 'HEAD' ? null : rangeBody(range, CHUNK_BYTES, block =>
    readChunk(key, track, block, vault, signal), () => {
    job.abort()
    binding.jobs.delete(job)
  })
  if (!body) binding.jobs.delete(job)
  return new Response(body, { status: range.partial ? 206 : 200, headers })
}

self.addEventListener('fetch', event => {
  const { request } = event
  const token = request.url.startsWith(playPath) ? request.url.slice(playPath.length) : ''
  if (validId(token) && ['GET', 'HEAD'].includes(request.method)) {
    event.respondWith(serveAudio(event, token).catch(() => new Response(null, { status: 503 })))
    return
  }
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (request.mode === 'navigate' && (url.pathname === new URL(scope).pathname || url.pathname === new URL(index).pathname)) {
    event.respondWith(caches.open(cacheName).then(cache => cache.match(index)).then(hit => hit || fetch(request)))
    return
  }
  if (urls.has(url.href)) {
    event.respondWith(caches.open(cacheName).then(cache => cache.match(request)).then(hit => hit || fetch(request)))
  }
})
