import { config } from './config.js'
import { isVariant, wordsOf } from './songs.js'

const TIMEOUT = 25_000
const STALL_MS = 25_000
const DOWNLOAD_MS = 120_000
const MAX_BYTES = 80_000_000
const QUALITY = 'lossless'
const PRIVATE_HOST = /^(localhost|.*\.local|.*\.internal)$|^(127|10|0)\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\.|^169\.254\.|^\[?::1\]?$|^\[?f[cd]/i
const LYRIC_TAG = /\b(?:lyrics?|lyric video)\b/i

/** A failure that says what a person can do about it. `queued` means the source is still fetching the song. */
export class AddonError extends Error {
  constructor(message, { status = 0, queued = false, retired = false, isOut = false } = {}) {
    super(message)
    /** Whether no source can be used at all, because every link is retired or over its limit. */
    this.isOut = isOut
    this.status = status
    this.queued = queued
    this.retired = retired
  }
}

/**
 * A service root from `FLAC_ADDONS`: "https://host", "https://host/key" or a manifest.json link.
 * The path is kept because it holds a personal key.
 */
export function normalizeRoot(link) {
  try {
    const url = new URL(String(link).trim())
    if (url.protocol !== 'https:' || url.username || url.password) return null
    const path = url.pathname.replace(/\/+$/, '').replace(/\/manifest\.json$/i, '')
    return `${url.origin}${path}`
  } catch {
    return null
  }
}

/** The configured sources, in the order they are tried. */
export function addonRoots(value = config.flacAddons) {
  return [...new Set(String(value ?? '').split(/[\s,]+/).map(normalizeRoot).filter(Boolean))]
}

/** Why a source refused, in the words of the source when it has any. */
async function askJson(url) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(TIMEOUT),
    headers: { accept: 'application/json', 'user-agent': 'MilkBot' }
  })
  const text = await response.text()
  let body
  try { body = text ? JSON.parse(text) : {} } catch { body = {} }
  if (response.ok) return body
  const said = String(body.error ?? body.message ?? '').trim()
  const queued = response.status === 404 && /queued|not in the .* catalog|still (?:fetching|loading)/i.test(said)
  const retired = /retired|expired|regenerate|invalid_or_expired|put your .*api key/i.test(said) || response.status === 401 || response.status === 410
  throw new AddonError(said || `The source answered ${response.status}.`, { status: response.status, queued, retired })
}

/** Songs a source has for the words, best first. */
export async function searchAddon(root, query) {
  const url = new URL(`${root}/search`)
  url.search = new URLSearchParams({ q: query, quality: QUALITY })
  const { tracks } = await askJson(url)
  return (Array.isArray(tracks) ? tracks : []).filter(track => track?.id && track?.title).map(track => ({
    id: String(track.id),
    title: String(track.title),
    artist: String(track.artist ?? ''),
    album: String(track.album ?? ''),
    seconds: Number(track.duration ?? (Number(track.durationMs) || 0) / 1000) || 0,
    format: String(track.format ?? track.codec ?? '')
  }))
}

/** The file the source has for one of its ids. */
export async function streamAddon(root, id, quality = QUALITY) {
  const url = new URL(`${root}/stream/${encodeURIComponent(id)}`)
  url.searchParams.set('quality', quality)
  const stream = await askJson(url)
  if (!stream?.url) throw new AddonError('The source gave no file for this song.', { status: 502 })
  return {
    url: String(stream.url),
    codec: String(stream.codec ?? stream.format ?? ''),
    format: String(stream.format ?? stream.codec ?? ''),
    sampleRate: Number(stream.sampleRate) || 0,
    bitDepth: Number(stream.bitDepth) || 0,
    encrypted: Boolean(stream.encrypted) || Boolean(stream.manifest && stream.manifest !== 'none')
  }
}

/** Matching recordings from a source, best first. Every word of the name has to be there; singer, version and length rank the rest. */
export function rankTracks(tracks, { title = '', artist = '', seconds = 0 }) {
  const name = wordsOf(title || '')
  if (!name.length) return []
  const artistWords = wordsOf(artist)
  const scored = tracks.map(track => {
    const words = new Set(wordsOf(`${track.title} ${track.artist}`))
    const fits = name.every(word => words.has(word))
    const drift = seconds && track.seconds ? Math.abs(track.seconds - seconds) : 0
    const variant = isVariant(track.title, title) || (LYRIC_TAG.test(track.title) && !LYRIC_TAG.test(title))
    const score = artistWords.filter(word => words.has(word)).length
      - (variant ? 4 : 0)
      - (seconds && !track.seconds ? 2 : 0)
      - (drift > 8 ? 1 : 0)
    return { track, fits, score, drift }
  }).filter(({ fits }) => fits)
  return scored.toSorted((a, b) => b.score - a.score || a.drift - b.drift).map(({ track }) => track)
}

/** Which of the source's songs is this one. */
export function pickTrack(tracks, meta) {
  return rankTracks(tracks, meta)[0] ?? null
}

/** What the bytes really are, whatever the source called them. */
export function formatOf(data) {
  if (data.subarray(0, 4).toString('latin1') === 'fLaC') return 'flac'
  if (data.subarray(4, 8).toString('latin1') === 'ftyp') return 'm4a'
  if (data.subarray(0, 3).toString('latin1') === 'ID3' || (data[0] === 0xff && (data[1] & 0xe0) === 0xe0)) return 'mp3'
  if (data.subarray(0, 4).toString('latin1') === 'OggS') return 'ogg'
  return 'bin'
}

/** The whole file behind a signed link. It can't point anywhere private, and aborts quickly if a stream stalls. */
export async function fetchAudio(url, { fetchImpl = fetch, stallMs = STALL_MS, totalMs = DOWNLOAD_MS } = {}) {
  let target
  try { target = new URL(url) } catch { throw new AddonError('The source gave an invalid link.') }
  if (target.protocol !== 'https:' || PRIVATE_HOST.test(target.hostname)) throw new AddonError('The source gave an unsafe link.')

  const controller = new AbortController()
  let timedOut = false
  let stallTimer
  const armStall = () => {
    clearTimeout(stallTimer)
    stallTimer = setTimeout(() => { timedOut = true; controller.abort() }, stallMs)
  }
  const totalTimer = setTimeout(() => { timedOut = true; controller.abort() }, totalMs)
  armStall()

  try {
    const response = await fetchImpl(target, {
      signal: controller.signal,
      redirect: 'follow',
      headers: { accept: '*/*', 'user-agent': 'MilkBot' }
    })
    if (!response.ok) throw new AddonError(`The file could not be downloaded (${response.status}).`, { status: response.status })
    if (PRIVATE_HOST.test(new URL(response.url).hostname)) throw new AddonError('The source gave an unsafe link.')
    const length = Number(response.headers.get('content-length') ?? 0)
    if (length > MAX_BYTES) throw new AddonError('That file is too big to send.', { status: 413 })
    const chunks = []
    let size = 0
    for await (const chunk of response.body) {
      armStall()
      size += chunk.length
      if (size > MAX_BYTES) throw new AddonError('That file is too big to send.', { status: 413 })
      chunks.push(chunk)
    }
    const data = Buffer.concat(chunks)
    if (data.length < 1024) throw new AddonError('The source sent an empty file.')
    return { data, format: formatOf(data), bytes: data.length }
  } catch (error) {
    if (timedOut || error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      throw new AddonError('The lossless source timed out while downloading this song.', { status: 504 })
    }
    throw error
  } finally {
    clearTimeout(stallTimer)
    clearTimeout(totalTimer)
  }
}

/** Downloads one track id, retrying once if a signed stream stalls or intermittently rejects with 403/5xx. */
async function pullStream(root, id, { stream = streamAddon, fetchFile = fetchAudio } = {}) {
  let info = await stream(root, id)
  if (info.encrypted) throw new AddonError('The source only has a segmented stream for this song.')
  try {
    return { info, file: await fetchFile(info.url) }
  } catch (error) {
    if (![403, 502, 503, 504].includes(error.status)) throw error
    if (error.status === 403) {
      info = await stream(root, id)
      if (info.encrypted) throw new AddonError('The source only has a segmented stream for this song.')
    }
    return { info, file: await fetchFile(info.url) }
  }
}

/** The service behind a link. Links that only differ in the key at the end have the same songs, so more of them only add requests. */
const serviceOf = root => root.replace(/\/[\w-]{16,}$/, '')

/** Asks one source for a song, by its id first and then by its name. Gives back the file as `track`, or the `problems` it ran into. */
async function askSource(root, { videoId, query, title, artist, seconds }, { search, stream, fetchFile }) {
  const problems = [], tried = new Set()
  const attempt = async (id, found = null) => {
    tried.add(id)
    const { info, file } = await pullStream(root, id, { stream, fetchFile })
    return { ...file, sampleRate: info.sampleRate, bitDepth: info.bitDepth, addon: root, found }
  }
  try {
    if (videoId) {
      try { return { track: await attempt(videoId) } } catch (error) {
        if (error.retired || error.status === 413 || error.status === 429) throw error
        problems.push(error)
      }
    }
    const text = `${title || query} ${artist}`.trim() || query
    if (!text) throw new AddonError('The source cannot look up that link.')
    const tracks = await search(root, text)
    const candidates = rankTracks(tracks, { title: title || query, artist, seconds }).filter(track => !tried.has(track.id))
    if (!candidates.length && !problems.length) throw new AddonError('The source does not have this song.', { status: 404 })
    for (const match of candidates.slice(0, 2)) {
      try { return { track: await attempt(match.id, match) } } catch (error) {
        if (error.retired || error.status === 413 || error.status === 429) throw error
        problems.push(error)
      }
    }
  } catch (error) {
    problems.push(error)
  }
  return { problems }
}

/**
 * The best file for a song from the configured sources: { data, format, bytes, sampleRate, bitDepth, addon }.
 * They are asked in order until one has it.
 */
export async function fetchAddonTrack({ videoId = '', query = '', title = '', artist = '', seconds = 0 }, roots = addonRoots(), deps = {}) {
  if (!roots.length) throw new AddonError('No lossless source is set up. Add a link to FLAC_ADDONS.')
  const { search = searchAddon, stream = streamAddon, fetchFile = fetchAudio } = deps
  const failed = [], settled = new Set()
  for (const root of roots) {
    if (settled.has(serviceOf(root))) continue
    const { track, problems } = await askSource(root, { videoId, query, title, artist, seconds }, { search, stream, fetchFile })
    if (track) return track
    const isOut = problems.some(error => error.retired || error.status === 429)
    failed.push({ isOut, problems })
    // Not there, or too big: the other links to the same service would only say it again.
    if (!isOut && problems.every(error => error.status === 404 || error.status === 413)) settled.add(serviceOf(root))
  }
  // A link that is over its limit says "queued" for every song, so what it said only counts when no link works.
  const working = failed.filter(({ isOut }) => !isOut)
  const problems = (working.length ? working : failed).flatMap(({ problems }) => problems)
  const retired = problems.find(error => error.retired)
  const big = problems.find(error => error.status === 413)
  const quota = problems.find(error => error.status === 429)
  const queued = !retired && !big && !quota && problems.some(error => error.queued)
  const reason = retired?.message ?? big?.message ?? quota?.message ?? problems.find(error => !error.queued)?.message
  throw new AddonError(reason || 'The lossless source is still fetching this song.', {
    queued, retired: Boolean(retired), status: big ? 413 : quota ? 429 : 0, isOut: !working.length
  })
}
