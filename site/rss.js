import { AUDIO_TYPES } from './crypto.js'

export function mediaURL(value, base = location.href) {
  if (!value) throw new Error('An HTTPS URL is required.')
  const url = new URL(value, base)
  if (url.username || url.password) throw new Error('URLs with embedded login details are unsupported.')
  if (url.protocol !== 'https:' && !(url.origin === location.origin && url.protocol === 'http:')) {
    throw new Error('An HTTPS URL is required.')
  }
  return url.href
}

export function parseFeed(xml, url) {
  if (/<!DOCTYPE/i.test(xml)) throw new Error('Feed document types are unsupported.')
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  if (doc.querySelector('parsererror')) throw new Error('The feed is not valid XML.')
  const root = doc.documentElement
  const child = (node, name) => [...node.children].find(element => element.localName === name)
  const titleOf = node => child(node, 'title')?.textContent.trim().slice(0, 512)
  const channel = root.localName === 'rss' ? child(root, 'channel') : root
  if (!channel || !['channel', 'feed'].includes(channel.localName)) throw new Error('Use an RSS or Atom podcast feed.')
  const itemName = channel.localName === 'channel' ? 'item' : 'entry'
  const episodes = []
  for (const item of [...channel.children].filter(element => element.localName === itemName).slice(0, 200)) {
    const enclosure = [...item.children].find(element => element.localName === 'enclosure' ||
      (element.localName === 'link' && element.getAttribute('rel') === 'enclosure'))
    const link = enclosure?.getAttribute('url') ?? enclosure?.getAttribute('href')
    const type = enclosure?.getAttribute('type')?.split(';')[0].trim().toLowerCase() || 'audio/mpeg'
    if (!link || (!type.startsWith('audio/') && type !== 'application/octet-stream')) continue
    let src
    try { src = mediaURL(link, url) } catch { continue }
    const title = titleOf(item) || 'Untitled episode'
    const pathSuffix = new URL(src).pathname.match(/\.[a-z0-9]{2,5}$/i)?.[0].toLowerCase()
    const mimeSuffix = [...AUDIO_TYPES].find(([, mime]) => mime === type)?.[0]
    const suffix = AUDIO_TYPES.has(pathSuffix) ? pathSuffix : mimeSuffix ?? '.bin'
    episodes.push({ src, title, type, filename: title + suffix })
  }
  if (!episodes.length) throw new Error('This feed has no supported audio enclosures.')
  return { title: titleOf(channel) || new URL(url).hostname, episodes }
}

export async function fetchBytes(response, limit) {
  if (!response.ok || !response.body) throw new Error('Request failed (' + response.status + ').')
  const declared = Number(response.headers.get('content-length'))
  const encoding = response.headers.get('content-encoding')
  if ((!encoding || encoding === 'identity') && declared > limit) {
    throw new Error('The file exceeds the download size limit.')
  }
  const reader = response.body.getReader()
  const chunks = []
  let size = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > limit) throw new Error('The file exceeds the download size limit.')
      chunks.push(value)
    }
  } catch (error) {
    await reader.cancel().catch(() => {})
    throw error
  } finally {
    reader.releaseLock()
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}
