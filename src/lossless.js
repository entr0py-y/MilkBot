import { coreOf, credits, fitsAsked, shortTitle, wordsOf } from './songs.js'
import { videoInfo } from './youtube.js'

/** NetEase Cloud Music through a public website, which anyone can ask without a key. */
const API = 'https://ncm.squid.wtf/api'
const TIMEOUT = 25_000
const STALL_MS = 25_000
const DOWNLOAD_MS = 120_000
const MAX_BYTES = 80_000_000
/** The bit rate to ask NetEase for. 999000 means "lossless" to it. */
const BIT_RATE = { flac: 999_000, mp3: 320_000 }
/** NetEase is in China and slow on one connection, so a big file comes in this many parts at once. */
const PARTS = 4
const SPLIT_FROM = 2_000_000
/** In seconds. The same recording is listed a little differently from place to place, and another version rarely comes this close. */
const DRIFT = 3
/** Also any address in brackets, because a private one can be written in many ways there. */
const PRIVATE_HOST = /^(localhost|.*\.local|.*\.internal)\.?$|^(127|10|0)\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\.|^169\.254\.|^\[/i
/** Chinese and Japanese words for a cover, an instrumental and other versions. */
const OTHER_VERSION = /伴奏|翻唱|翻自|翻奏|原唱|纯音乐|钢琴版|吉他版|女声版|男声版|加速|慢速|片段|剪辑|铃声|DJ版|カラオケ|off ?vocal|\binst\./i
const LATIN = /[a-z]/i

/** A failure that says what a person can do about it. `missing` means the song just isn't there. */
export class LosslessError extends Error {
  constructor(message, { status = 0, missing = false } = {}) {
    super(message)
    Object.assign(this, { status, missing })
  }
}

const notThere = () => new LosslessError('NetEase does not have this song.', { status: 404, missing: true })
const noAnswer = status => new LosslessError('The flac website did not answer.', { status })

/** What the bytes really are, whatever the source called them. */
export function formatOf(data) {
  if (data.subarray(0, 4).toString('latin1') === 'fLaC') return 'flac'
  if (data.subarray(4, 8).toString('latin1') === 'ftyp') return 'm4a'
  if (data.subarray(0, 3).toString('latin1') === 'ID3' || (data[0] === 0xff && (data[1] & 0xe0) === 0xe0)) return 'mp3'
  if (data.subarray(0, 4).toString('latin1') === 'OggS') return 'ogg'
  return 'bin'
}

/**
 * The whole file behind a signed link. It can't point anywhere private, and aborts quickly if a stream stalls.
 * When its size is known it is fetched in parts side by side, and in one piece if that doesn't work.
 */
export async function fetchAudio(url, { bytes = 0, fetchImpl = fetch, stallMs = STALL_MS, totalMs = DOWNLOAD_MS } = {}) {
  let target
  try { target = new URL(url) } catch { throw new LosslessError('The flac website gave a bad link.') }
  if (target.protocol !== 'https:' || PRIVATE_HOST.test(target.hostname)) throw new LosslessError('The flac website gave an unsafe link.')

  const controller = new AbortController()
  let timedOut = false
  let stallTimer
  const armStall = () => {
    clearTimeout(stallTimer)
    stallTimer = setTimeout(() => { timedOut = true; controller.abort() }, stallMs)
  }
  const totalTimer = setTimeout(() => { timedOut = true; controller.abort() }, totalMs)
  armStall()

  async function open(signal, range) {
    const response = await fetchImpl(target, {
      signal,
      redirect: 'follow',
      headers: { accept: '*/*', 'user-agent': 'MilkBot', ...(range && { range }) }
    })
    if (!response.ok) throw new LosslessError(`The file could not be downloaded (${response.status}).`, { status: response.status })
    if (PRIVATE_HOST.test(new URL(response.url).hostname)) throw new LosslessError('The flac website gave an unsafe link.')
    return response
  }

  async function read(response) {
    const chunks = []
    let size = 0
    for await (const chunk of response.body) {
      armStall()
      size += chunk.length
      if (size > MAX_BYTES) throw new LosslessError('That file is too big to send.', { status: 413 })
      chunks.push(chunk)
    }
    return Buffer.concat(chunks)
  }

  /** Null when the parts didn't work out, unless time ran out. */
  async function inParts() {
    const group = new AbortController()
    const signal = AbortSignal.any([controller.signal, group.signal])
    const size = Math.ceil(bytes / PARTS)
    try {
      return Buffer.concat(await Promise.all(Array.from({ length: PARTS }, async (_, at) => {
        const from = at * size, to = Math.min(bytes, from + size) - 1
        const response = await open(signal, `bytes=${from}-${to}`)
        // Anything but exactly this part of a file of exactly this size would be glued together wrong.
        if (response.status !== 206 || response.headers.get('content-range') !== `bytes ${from}-${to}/${bytes}`) throw new Error('No parts.')
        const part = await read(response)
        if (part.length !== to - from + 1) throw new Error('A part came short.')
        return part
      })))
    } catch (error) {
      group.abort()
      if (controller.signal.aborted) throw error
      return null
    }
  }

  async function inOnePiece() {
    const response = await open(controller.signal)
    if (Number(response.headers.get('content-length') ?? 0) > MAX_BYTES) throw new LosslessError('That file is too big to send.', { status: 413 })
    return read(response)
  }

  try {
    const data = (bytes >= SPLIT_FROM && bytes <= MAX_BYTES && await inParts()) || await inOnePiece()
    if (data.length < 1024) throw new LosslessError('The flac website sent an empty file.')
    return { data, format: formatOf(data), bytes: data.length }
  } catch (error) {
    if (timedOut || error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      throw new LosslessError('The flac website timed out while sending this song.', { status: 504 })
    }
    throw error
  } finally {
    clearTimeout(stallTimer)
    clearTimeout(totalTimer)
  }
}

async function ask(path, params) {
  const url = new URL(`${API}${path}`)
  url.search = new URLSearchParams(params)
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT), headers: { accept: 'application/json' } })
  const body = await response.json().catch(() => null)
  if (!response.ok || !body) throw noAnswer(response.status)
  return body
}

/** Songs NetEase has for the words, best first. */
export async function searchNetease(query) {
  const { result } = await ask('/cloudsearch', { keywords: query, limit: 10 })
  return (result?.songs ?? []).filter(song => song?.id && song.name).map(song => ({
    id: String(song.id),
    title: String(song.name),
    artist: (song.ar ?? []).map(({ name }) => name).filter(Boolean).join(', '),
    // Other names the singers and the song go by, like a Japanese singer's name in another script.
    aliases: (song.ar ?? []).flatMap(({ alias = [], alia = [], tns = [] }) => [...alias, ...alia, ...tns]),
    names: [...(song.tns ?? []), ...(song.alia ?? [])],
    album: String(song.al?.name ?? ''),
    seconds: Math.round((Number(song.dt) || 0) / 1000),
    isOriginal: song.originCoverType === 1,
    isCover: song.originCoverType === 2
  }))
}

/** Where the file of one song is, or null when there is only a worse one than asked for, or a preview. */
export async function linkNetease(id, format = 'flac') {
  const { data } = await ask('/song/url', { id, br: BIT_RATE[format] })
  const [file] = data ?? []
  if (!file?.url || file.type !== format || file.freeTrialInfo || (format === 'mp3' && !(file.br >= BIT_RATE.mp3))) return null
  return { url: String(file.url).replace(/^http:/, 'https:'), bytes: Number(file.size) || 0 }
}

/**
 * The results that are this very recording, best first. A wrong song is worse than no FLAC, so it has to have the same name,
 * the same length and one of the same singers, and not be another version that wasn't asked for.
 */
export function matchTracks(tracks, { title = '', artist = '', seconds = 0, asked = '' }) {
  const name = coreOf(title).join(' ')
  if (!name || !artist || !seconds) return []
  const found = tracks.map((track, at) => {
    const drift = Math.abs(track.seconds - seconds)
    const isSinger = credits(artist, new Set(wordsOf([track.artist, ...track.aliases].join(' '))))
    const isSameName = coreOf(track.title).join(' ') === name
    // A song can be listed under its Japanese name and carry the English one beside it.
    const isNamed = isSameName || (isSinger && coreOf(title).every(word => wordsOf(track.names.join(' ')).includes(word)))
    // A name written only in another script can't be compared. Then it has to be the first result, marked as the original.
    const isUnreadable = LATIN.test(artist) && !LATIN.test([track.artist, ...track.aliases].join('')) && at === 0 && track.isOriginal && isSameName && drift <= 1
    const fits = drift <= DRIFT && !OTHER_VERSION.test(track.title) && fitsAsked(track.title, `${title} ${asked}`) && (isSinger ? isNamed && !(track.isCover && !isSameName) : isUnreadable)
    return { track, fits, isSinger, drift }
  })
  return found.filter(({ fits }) => fits)
    .sort((a, b) => b.isSinger - a.isSinger || a.drift - b.drift || wordsOf(a.track.title).length - wordsOf(b.track.title).length)
    .map(({ track }) => track)
}

/** The file of one result, asked for once more if the link stalls or is refused. */
async function pull(id, format, { link, fetchFile }) {
  for (let attempt = 1; ; attempt++) {
    const file = await link(id, format)
    if (!file) return null
    try {
      const got = await fetchFile(file.url, { bytes: file.bytes })
      if (got.bytes < file.bytes) throw new LosslessError('The flac website sent only part of the song.', { status: 502 })
      return got
    } catch (error) {
      if (attempt > 1 || ![403, 502, 503, 504].includes(error.status)) throw error
    }
  }
}

/**
 * NetEase's file of a song as FLAC or 320 kbps MP3: { data, format, bytes, found }, or a LosslessError that says why not.
 * `song` is what is known about it: its name, singer and length, or only the YouTube video in a link.
 */
export async function fetchNetease({ videoId = '', query = '', title = '', fullTitle = '', artist = '', seconds = 0 }, { format = 'flac', search = searchNetease, link = linkNetease, fetchFile = fetchAudio, describe = videoInfo } = {}) {
  try {
    if (!title && videoId) {
      const video = await describe(videoId)
      if (video) ({ title: fullTitle, artist, seconds } = video)
      title = shortTitle(fullTitle)
    }
    if (!title || !artist || !seconds) throw notThere()
    const matches = matchTracks(await search(`${title} ${artist}`), { title, artist, seconds, asked: `${fullTitle} ${query}` })
    for (const track of matches.slice(0, 2)) {
      const file = await pull(track.id, format, { link, fetchFile })
      if (file) return { ...file, found: { title: track.title, artist: track.artist, album: track.album, seconds: track.seconds } }
    }
    throw notThere()
  } catch (error) {
    if (error instanceof LosslessError) throw error
    // Network errors have words only a programmer can use.
    console.error('Lossless website:', error.message)
    throw noAnswer(0)
  }
}
