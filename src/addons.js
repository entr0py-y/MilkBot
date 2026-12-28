import { config } from './config.js'
import { wordsOf } from './songs.js'

const TIMEOUT = 25_000
const MAX_BYTES = 80_000_000
const QUALITY = 'lossless'
const PRIVATE_HOST = /^(localhost|.*\.local|.*\.internal)$|^(127|10|0)\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\.|^169\.254\.|^\[?::1\]?$|^\[?f[cd]/i

/** A failure that says what a person can do about it. `queued` means the source is still fetching the song. */
export class AddonError extends Error {
  constructor(message, { status = 0, queued = false, retired = false } = {}) {
    super(message)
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
  const retired = /retired|expired|regenerate|invalid_or_expired/i.test(said) || response.status === 401 || response.status === 410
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

/** Which of the source's songs is this one. Every word of the name has to be there; the singer and the length break ties. */
export function pickTrack(tracks, { title = '', artist = '', seconds = 0 }) {
  const name = wordsOf(title || '')
  if (!name.length) return null
  const scored = tracks.map(track => {
    const words = new Set(wordsOf(`${track.title} ${track.artist}`))
    const drift = seconds && track.seconds ? Math.abs(track.seconds - seconds) : 0
    return { track, fits: name.every(word => words.has(word)), score: wordsOf(artist).filter(word => words.has(word)).length - (drift > 8 ? 3 : 0) }
  }).filter(({ fits }) => fits)
  return scored.toSorted((a, b) => b.score - a.score)[0]?.track ?? null
}

/** What the bytes really are, whatever the source called them. */
export function formatOf(data) {
  if (data.subarray(0, 4).toString('latin1') === 'fLaC') return 'flac'
  if (data.subarray(4, 8).toString('latin1') === 'ftyp') return 'm4a'
  if (data.subarray(0, 3).toString('latin1') === 'ID3' || (data[0] === 0xff && (data[1] & 0xe0) === 0xe0)) return 'mp3'
  if (data.subarray(0, 4).toString('latin1') === 'OggS') return 'ogg'
  return 'bin'
}

/** The whole file behind a signed link. It can't point anywhere private. */
export async function fetchAudio(url) {
  let target
  try { target = new URL(url) } catch { throw new AddonError('The source gave an invalid link.') }
  if (target.protocol !== 'https:' || PRIVATE_HOST.test(target.hostname)) throw new AddonError('The source gave an unsafe link.')
  const response = await fetch(target, {
    signal: AbortSignal.timeout(120_000),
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
    size += chunk.length
    if (size > MAX_BYTES) throw new AddonError('That file is too big to send.', { status: 413 })
    chunks.push(chunk)
  }
  const data = Buffer.concat(chunks)
  if (data.length < 1024) throw new AddonError('The source sent an empty file.')
  return { data, format: formatOf(data), bytes: data.length }
}

/**
 * The best file for a song from the configured sources: { data, format, bytes, sampleRate, bitDepth, addon }.
 * Each source is asked for the song by its own id first, then by its name.
 */
export async function fetchAddonTrack({ videoId = '', query = '', title = '', artist = '', seconds = 0 }, roots = addonRoots()) {
  if (!roots.length) throw new AddonError('No lossless source is set up. Add a link to FLAC_ADDONS.')
  const problems = []
  for (const root of roots) {
    try {
      let match = null
      let stream
      if (videoId) {
        try { stream = await streamAddon(root, videoId) } catch (error) {
          if (error.retired || error.status === 413) throw error
          problems.push(error)
        }
      }
      if (!stream) {
        const text = `${title || query} ${artist}`.trim() || query
        if (!text) throw new AddonError('The source cannot look up that link.')
        const tracks = await searchAddon(root, text)
        match = pickTrack(tracks, { title: title || query, artist, seconds })
        if (!match) throw problems.at(-1) ?? new AddonError('The source does not have this song.')
        stream = await streamAddon(root, match.id)
      }
      if (stream.encrypted) throw new AddonError('The source only has a segmented stream for this song.')
      const file = await fetchAudio(stream.url)
      return { ...file, sampleRate: stream.sampleRate, bitDepth: stream.bitDepth, addon: root, found: match }
    } catch (error) {
      if (!problems.includes(error)) problems.push(error)
    }
  }
  const queued = problems.some(error => error.queued)
  const retired = problems.find(error => error.retired)
  const big = problems.find(error => error.status === 413)
  const reason = retired?.message ?? big?.message ?? problems.find(error => !error.queued)?.message
  throw new AddonError(reason || 'The lossless source is still fetching this song.', { queued, retired: Boolean(retired), status: big ? 413 : 0 })
}
