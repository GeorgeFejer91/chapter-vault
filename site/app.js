import { AUDIO_TYPES, CHUNK_BYTES, MAX_AUDIO, decode, deriveKey, newSalt, open, seal, unwrap, validateCatalog, wrap } from './crypto.js'
import { get, put, remove } from './store.js'
import { fetchBytes, mediaURL, parseFeed } from './rss.js'
import { measureControls } from './measure.js'
import { readChunk } from './stream.js'

const el = id => document.getElementById(id)
const audio = el('audio')
const status = el('status')
const view = el('view')
const vaultUrl = new URL('./vault/', location.href)
const emptyState = () => ({ books: [], feeds: [], offline: {}, positions: {}, last: null })
let hosted, device, session, current, playerBlob
let streamSelection
let mode = 'device'
let playTicket = 0
let lastProgress = 0
let pendingWrites = Promise.resolve()
const fileUrls = new Set()

function say(text = '') { status.textContent = text }

function node(tag, text, className) {
  const result = document.createElement(tag)
  if (text) result.textContent = text
  if (className) result.className = className
  return result
}

function action(label, run, className) {
  const button = node('button', label, className)
  button.type = 'button'
  button.addEventListener('click', () => perform(button, run))
  return button
}

async function perform(button, run) {
  if (button.disabled || button.getAttribute('aria-disabled') === 'true') return
  const owner = session
  button.setAttribute('aria-disabled', 'true')
  say()
  try { await run() }
  catch (error) {
    if (session === owner && error.name !== 'AbortError') say(error.message || 'The operation failed.')
  } finally { button.removeAttribute('aria-disabled') }
}

function persist(owner) {
  const snapshot = structuredClone(owner.state)
  pendingWrites = pendingWrites.catch(() => {}).then(async () => {
    await put(owner.scope + ':state', await wrap(owner.key, 'state', snapshot))
  })
  return pendingWrites
}

function checkActive(owner) {
  if (owner !== session) throw new DOMException('The library is locked.', 'AbortError')
}

const assetKey = (owner, track) => owner.scope + ':audio:' + track.id

async function encryptedBytes(owner, track) {
  const saved = await get(assetKey(owner, track))
  if (saved) return saved
  if (track.kind === 'local') throw new Error('This file is missing from this device.')
  if (track.stream) {
    const clear = new Uint8Array(track.stream.length)
    for (let index = 0; index < track.stream.blocks.length; index++) {
      checkActive(owner)
      const offset = index * CHUNK_BYTES
      const block = await readChunk(owner.key, track, index, vaultUrl, owner.stop.signal)
      clear.set(block.subarray(0, clear.length - offset), offset)
    }
    return seal(owner.key, 'media:' + track.id, clear)
  }
  const encrypted = track.kind === 'hosted'
  const url = encrypted ? new URL('media/' + track.id + '.bin', vaultUrl) : track.src
  const signal = AbortSignal.any([owner.stop.signal, AbortSignal.timeout(90_000)])
  let response
  try { response = await fetch(url, { credentials: 'omit', cache: 'no-store', signal }) }
  catch (error) {
    checkActive(owner)
    throw new Error(encrypted ? 'The encrypted chapter could not be downloaded.' : 'The podcast host may allow streaming but block in-app downloads.')
  }
  const bytes = await fetchBytes(response, MAX_AUDIO + (encrypted ? 28 : 0))
  return encrypted ? bytes : seal(owner.key, 'media:' + track.id, bytes)
}

async function audioBlob(owner, track) {
  const clear = await open(owner.key, 'media:' + track.id, await encryptedBytes(owner, track))
  checkActive(owner)
  return new Blob([clear], { type: track.type })
}

async function toggleOffline(track) {
  const owner = session
  const key = assetKey(owner, track)
  const saved = owner.state.offline[track.id]
  if (saved) {
    delete owner.state.offline[track.id]
    await persist(owner)
    await remove(key)
  } else {
    say('Saving for offline listening…')
    const encrypted = await encryptedBytes(owner, track)
    await open(owner.key, 'media:' + track.id, encrypted)
    checkActive(owner)
    await put(key, encrypted)
    owner.state.offline[track.id] = true
    try { await persist(owner) }
    catch (error) {
      delete owner.state.offline[track.id]
      await remove(key)
      throw error
    }
    navigator.storage?.persist?.().catch(() => {})
  }
  checkActive(owner)
  render()
  say(saved ? 'Removed the offline copy.' : 'Saved for offline listening.')
}

async function download(track) {
  const owner = session
  say('Preparing the audio file…')
  const blob = await audioBlob(owner, track)
  const url = URL.createObjectURL(blob)
  fileUrls.add(url)
  const link = node('a', 'Save ' + track.title)
  link.href = url
  link.download = (track.filename || track.title + '.mp3').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
  status.replaceChildren(link, ' · This file can be played outside the vault.')
  link.focus()
  setTimeout(() => {
    if (fileUrls.delete(url)) URL.revokeObjectURL(url)
    if (link.isConnected) say()
  }, 120_000)
}

function writeProgress() {
  const owner = session
  if (!owner || !current || audio.readyState === 0) return
  owner.state.positions[current.id] = audio.ended ? 0 : audio.currentTime
  owner.state.last = current.id
  persist(owner).catch(() => { if (owner === session) say('Playback position could not be saved.') })
}

function stopStream() {
  if (!streamSelection) return
  const { worker, token } = streamSelection
  streamSelection = null
  if (worker.state !== 'redundant') worker.postMessage({ kind: 'stream-close', token })
  const controller = navigator.serviceWorker.controller
  if (controller && worker !== controller) controller.postMessage({ kind: 'stream-close', token })
}

async function streamURL(owner, track, ticket) {
  const worker = navigator.serviceWorker?.controller
  if (!worker) throw new Error('Reload the app to enable secure streaming.')
  checkActive(owner)
  stopStream()
  const token = crypto.randomUUID()
  streamSelection = { worker, token, owner, track }
  const { port1, port2 } = new MessageChannel()
  try {
    const ready = await new Promise(resolve => {
      const timer = setTimeout(() => resolve(false), 3500)
      port1.onmessage = event => {
        clearTimeout(timer)
        resolve(event.data === true)
      }
      worker.postMessage({ kind: 'stream-register', token }, [port2])
    })
    checkActive(owner)
    if (ticket !== playTicket) return
    if (!ready) {
      stopStream()
      throw new Error('Reload the app to enable secure streaming.')
    }
    return new URL('play/' + token, location.href).href
  } finally { port1.close() }
}

navigator.serviceWorker?.addEventListener('message', event => {
  const selection = streamSelection
  if (event.data?.kind !== 'stream-describe' || event.source !== navigator.serviceWorker.controller ||
      !selection || session !== selection.owner || event.data.token !== selection.token) return
  event.ports[0]?.postMessage({ key: selection.owner.key, track: selection.track })
})

async function play(track) {
  const owner = session
  const ticket = ++playTicket
  const saved = owner.state.offline[track.id]
  let source = track.src
  if (track.stream && !saved) {
    say('Opening encrypted stream…')
    source = await streamURL(owner, track, ticket)
    if (ticket !== playTicket) return
  } else if (track.kind !== 'podcast' || saved) {
    say(saved ? 'Opening offline audio…' : 'Opening encrypted audio…')
    const blob = await audioBlob(owner, track)
    if (ticket !== playTicket) return
    source = URL.createObjectURL(blob)
  }
  checkActive(owner)
  if (!track.stream || saved) stopStream()
  const previous = playerBlob
  const offset = owner.state.positions[track.id] || 0
  writeProgress()
  playerBlob = source.startsWith('blob:') ? source : null
  current = track
  audio.onloadedmetadata = () => {
    if (current === track && offset < audio.duration) audio.currentTime = offset
  }
  audio.src = source
  if (previous) URL.revokeObjectURL(previous)
  audio.playbackRate = Number(el('speed').value)
  el('now-title').textContent = track.title
  el('now-source').textContent = track.collection
  el('player').hidden = false
  if ('mediaSession' in navigator && 'MediaMetadata' in window) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: track.title, album: track.collection })
  }
  say()
  await audio.play().catch(() => {
    if (ticket === playTicket) say('Tap play in the audio controls.')
  })
}

const bookTracks = (book, kind) => book.tracks.map(track => ({ ...track, kind, collection: book.title, group: book.id }))
const feedTracks = feed => feed.episodes.map(track => ({ ...track, kind: 'podcast', collection: feed.title, group: feed.id }))
const allTracks = owner => [
  ...owner.catalog.books.flatMap(book => bookTracks(book, 'hosted')),
  ...owner.state.books.flatMap(book => bookTracks(book, 'local')),
  ...owner.state.feeds.flatMap(feedTracks),
]

function row(track, index, subtitle) {
  const item = node('li', '', 'row')
  const title = node('div', '', 'name')
  title.append(node('strong', (index == null ? '' : (index + 1) + '. ') + track.title))
  if (subtitle) title.append(node('span', subtitle))
  const buttons = node('div', '', 'actions stretch-actions')
  const add = (label, run, style, key = label) => {
    const button = action(label, run, style)
    button.setAttribute('aria-label', label + ' — ' + track.title)
    button.dataset.focusKey = key + ':' + track.id
    buttons.append(button)
  }
  add('Play', () => play(track), 'primary')
  if (track.kind !== 'local') {
    add(session.state.offline[track.id] ? 'Remove offline copy' : 'Save offline', () => toggleOffline(track), '', 'offline')
  }
  add('Export file', () => download(track))
  item.append(title, buttons)
  return item
}

function group(key, title, subtitle, tracks, tools) {
  const details = node('details', '', 'collection stretch-accordion')
  details.open = session.expanded.has(key)
  details.append(node('summary', title))
  const content = node('div', '', 'accordion-body')
  if (subtitle) content.append(node('p', subtitle, 'collection-author'))
  if (tools) content.append(tools)
  const list = node('ol', '', 'rows')
  list.append(...tracks.map((track, index) => row(track, index)))
  content.append(list)
  details.append(content)
  details.addEventListener('toggle', () => {
    if (!session || !details.isConnected) return
    if (details.open) session.expanded.add(key)
    else session.expanded.delete(key)
    if (details.open) measureControls(details)
  })
  return details
}

function field(label, input) {
  const wrapper = node('label', label, 'field')
  wrapper.append(input)
  return wrapper
}

function tool(label, run) {
  const details = node('details', '', 'tool stretch-accordion')
  details.append(node('summary', label))
  const form = node('form', '', 'accordion-body')
  const submit = node('button', label, 'primary')
  submit.type = 'submit'
  form.addEventListener('submit', event => {
    event.preventDefault()
    perform(submit, run)
  })
  details.append(form)
  return { details, form, submit }
}

const extension = name => name.slice(name.lastIndexOf('.')).toLowerCase()

function bookForm() {
  const title = Object.assign(node('input'), { required: true, maxLength: 160 })
  const files = Object.assign(node('input'), { type: 'file', multiple: true, required: true,
    accept: [...AUDIO_TYPES.keys()].join(',') })
  const { details, form, submit } = tool('Import audio files', async () => {
    const owner = session
    const name = title.value.trim()
    const picks = [...files.files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    if (!name || !picks.length || picks.some(file => !file.size || file.size > MAX_AUDIO || !AUDIO_TYPES.has(extension(file.name)))) {
      throw new Error('Enter a title and select supported, nonempty files up to 48 MiB each.')
    }
    const saved = []
    const id = crypto.randomUUID()
    try {
      say('Encrypting audio files…')
      for (const file of picks) {
        checkActive(owner)
        const track = { id: crypto.randomUUID(), title: file.name.slice(0, -extension(file.name).length),
          filename: file.name, type: AUDIO_TYPES.get(extension(file.name)) }
        const data = await seal(owner.key, 'media:' + track.id, await file.arrayBuffer())
        checkActive(owner)
        await put(assetKey(owner, track), data)
        saved.push(track)
      }
      checkActive(owner)
      for (const track of saved) owner.state.offline[track.id] = true
      owner.state.books.push({ id, title: name, tracks: saved })
      await persist(owner)
    } catch (error) {
      owner.state.books = owner.state.books.filter(book => book.id !== id)
      for (const track of saved) delete owner.state.offline[track.id]
      await Promise.allSettled(saved.map(track => remove(assetKey(owner, track))))
      throw error
    }
    checkActive(owner)
    owner.expanded.add(id)
    navigator.storage?.persist?.().catch(() => {})
    render()
    say('Imported to this device’s encrypted library.')
  })
  form.append(field('Book title', title), field('Audio files', files), submit)
  return details
}

async function readFeed(owner, url, file) {
  if (file) {
    if (file.size > 2 * 1024 * 1024) throw new Error('Feed files can be up to 2 MiB.')
    return parseFeed(await file.text(), url || location.href)
  }
  let response
  try {
    response = await fetch(url, { credentials: 'omit', cache: 'no-store',
      signal: AbortSignal.any([owner.stop.signal, AbortSignal.timeout(15_000)]) })
  } catch {
    checkActive(owner)
    throw new Error('The feed could not be read. If its host blocks browsers, save the RSS XML and import the file.')
  }
  return parseFeed(decode(await fetchBytes(response, 2 * 1024 * 1024)), response.url || url)
}

async function updateFeed(url, file, existing) {
  const owner = session
  const next = await readFeed(owner, url, file)
  checkActive(owner)
  const matching = new Map((existing?.episodes || []).map(episode => [episode.src, episode]))
  const episodes = next.episodes.map(episode => ({ ...episode, id: matching.get(episode.src)?.id ?? crypto.randomUUID() }))
  for (const episode of existing?.episodes || []) {
    if (owner.state.offline[episode.id] && !episodes.some(item => item.id === episode.id)) episodes.push(episode)
  }
  const feed = { id: existing?.id ?? crypto.randomUUID(), url, title: next.title, episodes }
  const previous = owner.state.feeds
  owner.state.feeds = previous.filter(item => item.id !== feed.id).concat(feed)
  try { await persist(owner) } catch (error) { owner.state.feeds = previous; throw error }
  checkActive(owner)
  owner.expanded.add(feed.id)
  render()
  say(existing ? 'Podcast refreshed.' : 'Podcast added.')
}

function podcastForm() {
  const url = Object.assign(node('input'), { type: 'url', maxLength: 2048, placeholder: 'https://example.com/feed.xml' })
  const file = Object.assign(node('input'), { type: 'file', accept: '.xml,.rss,.atom,text/xml,application/xml' })
  const { details, form, submit } = tool('Add RSS feed', async () => {
    const feedUrl = url.value.trim() ? mediaURL(url.value.trim()) : ''
    const saved = file.files[0]
    if (!feedUrl && !saved) throw new Error('Enter a feed URL or choose an RSS file.')
    const existing = feedUrl && session.state.feeds.find(feed => feed.url === feedUrl)
    await updateFeed(feedUrl, saved, existing)
  })
  form.append(field('Feed URL', url), field('RSS or Atom file (optional)', file), submit)
  return details
}

function render() {
  if (!session) return
  const owner = session
  const focusKey = document.activeElement?.dataset.focusKey
  const stack = node('div', '', 'stack')
  const last = owner.state.last && allTracks(owner).find(track => track.id === owner.state.last)
  if (last && owner.view === 'books') stack.append(action('Resume ' + last.title, () => play(last), 'quiet resume'))
  for (const tab of document.querySelectorAll('[data-view]')) {
    tab.setAttribute('aria-pressed', String(tab.dataset.view === owner.view))
  }
  if (owner.view === 'books') {
    stack.append(bookForm())
    for (const [books, kind] of [[owner.catalog.books, 'hosted'], [owner.state.books, 'local']]) {
      for (const book of books) stack.append(group(book.id, book.title, book.author, bookTracks(book, kind)))
    }
    if (!owner.catalog.books.length && !owner.state.books.length) stack.append(node('p', 'Your audiobook library is empty.', 'empty'))
  } else if (owner.view === 'podcasts') {
    stack.append(podcastForm())
    for (const feed of owner.state.feeds) {
      const tools = feed.url && node('div', '', 'actions stretch-actions feed-tools')
      if (tools) tools.append(action('Refresh episodes', () => updateFeed(feed.url, null, feed)))
      stack.append(group(feed.id, feed.title, '', feedTracks(feed), tools))
    }
    if (!owner.state.feeds.length) stack.append(node('p', 'Add a podcast feed to start listening.', 'empty'))
  } else {
    const available = allTracks(owner).filter(track => owner.state.offline[track.id])
    if (available.length) {
      const list = node('ul', '', 'rows collection stretch-accordion')
      list.append(...available.map(track => row(track, null, track.collection)))
      stack.append(list)
    } else stack.append(node('p', 'Audio saved for offline listening appears here.', 'empty'))
  }
  view.replaceChildren(stack)
  measureControls(view)
  if (focusKey) {
    const restored = view.querySelector('[data-focus-key="' + CSS.escape(focusKey) + '"]')
      ?? document.querySelector('[data-view][aria-pressed="true"]')
    restored?.focus({ preventScroll: true })
  }
}

function showLock() {
  const enroll = mode === 'device' && !device
  el('lock-title').textContent = enroll ? 'Create a device vault' : 'Unlock your library'
  el('lock-help').textContent = enroll
    ? 'Choose a passphrase for this device.'
    : mode === 'hosted' ? 'Enter the passphrase shared by the library owner.' : 'Enter this device’s vault passphrase.'
  el('password').autocomplete = enroll ? 'new-password' : 'current-password'
  el('unlock').textContent = enroll ? 'Create vault' : 'Unlock'
  el('unlock-form').hidden = false
  el('switch-vault').hidden = !hosted
  el('switch-vault').textContent = mode === 'hosted' ? 'Use a device-only library' : 'Use the hosted library'
}

async function unlock() {
  const input = el('password')
  const password = input.value
  input.value = ''
  const enrolling = mode === 'device' && !device
  const record = mode === 'hosted' ? hosted : device
  const salt = record?.salt ?? newSalt()
  const scope = mode + ':' + salt
  let key
  let catalog = { version: 1, books: [] }
  try {
    key = await deriveKey(password, salt)
    if (mode === 'hosted') catalog = validateCatalog(await unwrap(key, 'catalog', hosted.ciphertext))
    else if (!enrolling) {
      const proof = await unwrap(key, 'device-check', device.ciphertext)
      if (proof.version !== 1) throw new Error('Unsupported device vault.')
    }
  } catch {
    input.focus()
    throw new Error('Unable to unlock. Check the passphrase.')
  }
  if (mode === 'hosted') await put('catalog', hosted)
  if (enrolling) {
    const newDevice = { salt, ciphertext: await wrap(key, 'device-check', { version: 1 }) }
    await put('device', newDevice)
    device = newDevice
  }
  await pendingWrites.catch(() => {})
  const encryptedState = await get(scope + ':state')
  const state = encryptedState ? await unwrap(key, 'state', encryptedState) : emptyState()
  session = { scope, key, catalog, state, view: 'books', expanded: new Set(), stop: new AbortController() }
  el('locked').hidden = true
  el('library').hidden = false
  el('lock').hidden = false
  render()
  el('library-title').focus()
}

function lock() {
  writeProgress()
  const owner = session
  session = null
  owner.stop.abort()
  stopStream()
  playTicket++
  current = null
  audio.pause()
  audio.removeAttribute('src')
  audio.onloadedmetadata = null
  audio.load()
  if (playerBlob) URL.revokeObjectURL(playerBlob)
  playerBlob = null
  for (const url of fileUrls) URL.revokeObjectURL(url)
  fileUrls.clear()
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = null
  el('now-title').textContent = ''
  el('now-source').textContent = ''
  el('player').hidden = true
  el('library').hidden = true
  el('lock').hidden = true
  view.replaceChildren()
  el('locked').hidden = false
  showLock()
  say()
  el('password').focus()
}

el('unlock-form').addEventListener('submit', event => {
  event.preventDefault()
  el('switch-vault').disabled = true
  perform(el('unlock'), unlock).finally(() => { el('switch-vault').disabled = false })
})
el('switch-vault').addEventListener('click', () => {
  mode = mode === 'hosted' ? 'device' : 'hosted'
  say()
  showLock()
  el('password').focus()
})
el('lock').addEventListener('click', lock)
document.querySelectorAll('[data-view]').forEach(tab => tab.addEventListener('click', () => {
  if (!session) return
  session.view = tab.dataset.view
  say()
  render()
}))
document.querySelectorAll('[data-skip]').forEach(button => button.addEventListener('click', () => {
  if (audio.readyState) audio.currentTime = Math.max(0, Math.min(audio.duration, audio.currentTime + Number(button.dataset.skip)))
}))
el('speed').addEventListener('change', event => { audio.playbackRate = Number(event.target.value) })
audio.addEventListener('pause', writeProgress)
audio.addEventListener('ended', () => {
  writeProgress()
  if (!session || !current || current.kind === 'podcast') return
  const tracks = allTracks(session)
  const next = tracks[tracks.findIndex(track => track.id === current.id) + 1]
  if (next?.group === current.group) play(next).catch(error => {
    if (error.name !== 'AbortError') say(error.message)
  })
})
audio.addEventListener('error', () => { if (current) say('This audio could not be played.') })
audio.addEventListener('timeupdate', () => {
  if (Date.now() - lastProgress < 8_000) return
  lastProgress = Date.now()
  writeProgress()
})
new ResizeObserver(entries => {
  for (const entry of entries) document.body.style.setProperty('--player-space', entry.target.offsetHeight + 'px')
}).observe(el('player'))

async function start() {
  device = await get('device')
  hosted = await get('catalog')
  try {
    const response = await fetch(new URL('catalog.json', vaultUrl), {
      credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(5_000),
    })
    if (response.ok) {
      const candidate = JSON.parse(decode(await fetchBytes(response, 2 * 1024 * 1024)))
      if ([1, 2].includes(candidate.version) && typeof candidate.salt === 'string' && typeof candidate.ciphertext === 'string') hosted = candidate
    }
  } catch { /* An already opened hosted library can be unlocked offline. */ }
  mode = hosted ? 'hosted' : 'device'
  showLock()
}

measureControls()
start().catch(() => say('Browser storage is unavailable. Open Chapter Vault in a regular browser window.'))
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js', { type: 'module' }).catch(() => {})
