import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { fetchAddonTrack } from './addons.js'
import { flacInfo, probeAudio, tagFlac, toMp3 } from './media.js'
import { findOne, shortTitle } from './songs.js'

const run = promisify(execFile)
const MAX_BYTES = 80_000_000
/** Longer than this is a mix or an album, not a song. */
export const MAX_SECONDS = 20 * 60
const TIMEOUT = 180_000

/** Asking for the same song twice in a row is common, and the lossless file is 40 MB or more. One is kept for a little while. */
const CACHE_DIR = path.join(tmpdir(), 'wa-song-cache')
const CACHE_MS = 15 * 60_000
const CACHE_ID = /^[\w-]{6,40}$/

/** The last song's own file, when it's still recent. */
async function fromCache(videoId) {
  if (!CACHE_ID.test(videoId ?? '')) return null
  try {
    const meta = JSON.parse(await readFile(path.join(CACHE_DIR, `${videoId}.json`), 'utf8'))
    if (Date.now() - meta.at > CACHE_MS) { await rm(CACHE_DIR, { recursive: true, force: true }); return null }
    const data = await readFile(path.join(CACHE_DIR, `${videoId}.flac`))
    if (data.length < 1024 || !flacInfo(data)?.rate) return null
    return { data, format: 'flac', bytes: data.length, sampleRate: meta.sampleRate, bitDepth: meta.bitDepth, fromCache: true }
  } catch {
    return null
  }
}

/** Keeps this song's file instead of the one before it, written aside and moved in whole. */
async function remember(videoId, source) {
  if (!CACHE_ID.test(videoId ?? '') || source.format !== 'flac' || source.data.length < 1024) return
  try {
    await rm(CACHE_DIR, { recursive: true, force: true })
    await mkdir(CACHE_DIR, { recursive: true })
    const part = path.join(CACHE_DIR, `${videoId}.part`)
    await writeFile(part, source.data)
    await rename(part, path.join(CACHE_DIR, `${videoId}.flac`))
    await writeFile(path.join(CACHE_DIR, `${videoId}.json`), JSON.stringify({ at: Date.now(), sampleRate: source.sampleRate, bitDepth: source.bitDepth }))
  } catch (error) {
    console.error('Song cache:', error.message)
  }
}

/** Whether the file already says what we would write on it. */
const tagsFit = (tags, { title, artist }) => Boolean(title && artist) &&
  String(tags?.title ?? '').trim().toLowerCase() === title.trim().toLowerCase() &&
  String(tags?.artist ?? '').trim().toLowerCase() === artist.trim().toLowerCase()

/** A failure that says what a person can do about it. */
export class SongError extends Error {
  constructor(message, { queued = false, retired = false, unset = false, noFlac = false, tooLong = false, tooBig = false } = {}) {
    super(message)
    Object.assign(this, { queued, retired, unset, noFlac, tooLong, tooBig })
  }
}

const LINK = /https?:\/\/[^\s<>"']+/i

/** The YouTube video in a link, or nothing. "youtu.be/x", "watch?v=x", "shorts/x" and "music.youtube.com" all count. */
export function youtubeId(text) {
  const link = text?.match(LINK)?.[0]
  if (!link || !URL.canParse(link)) return ''
  const url = new URL(link), host = url.hostname.replace(/^(?:www|m|music)\./, '')
  if (host === 'youtu.be') return /^\/([\w-]{11})(?:$|[/?])/.exec(url.pathname)?.[1] ?? ''
  if (host !== 'youtube.com') return ''
  const id = url.searchParams.get('v')
  if (/^[\w-]{11}$/.test(id ?? '')) return id
  return /^\/(?:shorts|embed|live|v)\/([\w-]{11})/.exec(url.pathname)?.[1] ?? ''
}

/** What is known about the song before its file is. */
async function resolve(text, find) {
  const link = text.match(LINK)?.[0] ?? ''
  if (link) {
    // Lossless sources only know YouTube. Anything else goes straight to yt-dlp.
    return { link, videoId: youtubeId(link), query: '', title: '', artist: '', album: '', seconds: 0 }
  }
  const song = await find(text).catch(error => { console.error('Song search:', error.message); return null })
  if (!song) return { link: '', videoId: '', query: text, title: text, artist: '', album: '', seconds: 0 }
  return {
    link: song.link ?? '', videoId: song.id ?? '', query: text,
    title: shortTitle(song.title ?? ''), artist: song.artist || song.by || '', album: song.album ?? '', seconds: Number(song.seconds) || 0
  }
}

/** What yt-dlp says when it can't get a song, in words for people. */
function explain(error) {
  if (error.code === 'ENOENT') return new SongError('The downloader is not installed.')
  const said = String(error.stderr ?? error.message ?? '')
  console.error('yt-dlp:', said.trim().split('\n').at(-1) || error.message)
  if (/403|unable to download video data|no video formats/i.test(said)) return new SongError('YouTube is blocking downloads from this network right now.')
  if (/does not pass filter|duration/i.test(said) && !/unable to download/i.test(said)) return new SongError('That one is longer than 20 minutes. Pick a single song.', { tooLong: true })
  if (/login|private|sign in|age|members only|confirm your age/i.test(said)) return new SongError('That song is private or age-locked.')
  if (/unavailable|not available|removed|does not exist/i.test(said)) return new SongError('That song is not on YouTube any more.')
  return new SongError('That song could not be downloaded right now.')
}

/** A full song from YouTube as a 320 kbps MP3, with its name in it. */
async function fromYoutube({ link, videoId, query }, meta) {
  const dir = await mkdtemp(path.join(tmpdir(), 'wa-song-'))
  const target = link || (videoId ? `https://www.youtube.com/watch?v=${videoId}` : `ytsearch1:${query}`)
  try {
    const { stdout } = await run('yt-dlp', [
      '--ignore-config', '--no-warnings', '--quiet', '--no-playlist',
      '--max-filesize', String(MAX_BYTES), '--match-filter', `duration<=${MAX_SECONDS}`,
      '-f', 'ba[ext=m4a]/ba/b', '-x', '--audio-format', 'mp3', '--audio-quality', '320K', '--embed-metadata',
      '--no-simulate', '--print', '%(title)s\t%(artist)s\t%(uploader)s\t%(duration)s',
      '-o', path.join(dir, 'song.%(ext)s'), '--', target
    ], { timeout: TIMEOUT, maxBuffer: 10_000_000 })
    const [file] = (await readdir(dir)).filter(name => name.endsWith('.mp3'))
    if (!file) throw new SongError('That song could not be downloaded.')
    const full = path.join(dir, file)
    if ((await stat(full)).size > MAX_BYTES) throw new SongError('That song is too big to send.')
    const [title = '', artist = '', uploader = '', length = ''] = (stdout.trim().split('\n').at(-1) ?? '').split('\t')
    const singer = (!/^na$/i.test(artist) && artist) || String(uploader).replace(/\s*-\s*topic$/i, '') || ''
    const data = await readFile(full)
    return {
      data, ext: 'mp3', mimetype: 'audio/mpeg', bytes: data.length,
      title: meta.title || title || '', artist: meta.artist || singer || '',
      album: meta.album || '', seconds: meta.seconds || Number(length) || 0, label: 'MP3 320 kbps', source: 'youtube'
    }
  } catch (error) {
    throw error instanceof SongError ? error : explain(error)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/** Names a file can have on a phone. */
export function songFileName({ title = '', artist = '', ext = 'mp3' }) {
  const clean = text => String(text).replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim()
  const name = [clean(title) || 'song', clean(artist)].filter(Boolean).join(' - ').slice(0, 120).trim()
  return `${name || 'song'}.${ext}`
}

/** "4:29", from seconds. */
export function clock(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

/** The song's own name and singer, from the source when the search didn't know them. */
const metaOf = (track, found = {}) => ({
  title: track.title || found.title || '',
  artist: track.artist || found.artist || '',
  album: track.album || found.album || '',
  seconds: track.seconds || found.seconds || 0
})

/**
 * A whole song as a file, from the configured lossless sources first and YouTube after.
 * `format` is "mp3" for /song or "flac" for /flac. It returns what it really got:
 * { data, ext, mimetype, bytes, title, artist, album, seconds, label, source }.
 * `onOut` hears about it when every lossless source is retired or over its limit.
 * When /flac can't have a FLAC it gets YouTube's MP3, with the SongError that says why as `fallback`.
 */
export async function downloadTrack(text, { format = 'mp3', addons = fetchAddonTrack, find = findOne, youtube = fromYoutube, onFound = () => {}, onOut = () => {} } = {}) {
  const track = await resolve(text, find)
  onFound(track)
  if (track.seconds > MAX_SECONDS) throw new SongError('That one is longer than 20 minutes. Pick a single song.', { tooLong: true })
  if (format !== 'flac') return fromSources(track, { format, addons, youtube, onOut })
  try {
    return await fromSources(track, { format, addons, youtube, onOut })
  } catch (error) {
    if (!(error instanceof SongError)) throw error
    try {
      return { ...await mp3FromYoutube(track, youtube), fallback: error }
    } catch (second) {
      console.error('MP3 instead of FLAC:', second.message)
      // Why there is no FLAC says more than why there is no MP3 either, unless the link was never a single song.
      throw second.tooLong ? second : error
    }
  }
}

async function mp3FromYoutube(track, youtube) {
  const file = await youtube(track, metaOf(track))
  const heard = file.seconds ? null : await probeAudio(file.data)
  return { ...file, seconds: file.seconds || heard.seconds }
}

/** The song in the asked format, from the disk, the lossless sources, or for an MP3 from YouTube. */
async function fromSources(track, { format, addons, youtube, onOut }) {
  // The same song again is already on the disk, from the last 15 minutes or so.
  let source = await fromCache(track.videoId)
  try {
    if (!source) source = await addons({ ...track })
  } catch (error) {
    console.error('Lossless source:', `${error.retired ? 'retired link: ' : ''}${error.message}`)
    if (error.isOut) onOut(error)
    if (format === 'flac') {
      if (error.status === 413) throw new SongError(error.message, { tooBig: true })
      const said = error?.status === undefined || !error.message ? 'The lossless source did not answer.' : error.message
      throw new SongError(said, {
        queued: Boolean(error.queued), retired: Boolean(error.retired),
        unset: /FLAC_ADDONS/.test(said)
      })
    }
  }

  if (!source) {
    if (format === 'flac') throw new SongError('The lossless source does not have this song.', { noFlac: true })
    return mp3FromYoutube(track, youtube)
  }
  // For /flac the file is remembered after tagging, so a repeat sends the ready one.
  if (!source.fromCache && format === 'mp3') await remember(track.videoId, source)

  const meta = metaOf(track, source.found)
  // A FLAC's header has its own length, rate and depth, so probing it would only copy 40 MB to a temp file for nothing.
  const header = source.format === 'flac' ? flacInfo(source.data) : null
  const heard = header
    ? { bits: header.bits, sampleRate: header.rate, seconds: header.seconds }
    : await probeAudio(source.data)
  const seconds = meta.seconds || heard.seconds

  if (format === 'mp3') {
    const data = await toMp3(source.data, meta)
    return {
      data, ext: 'mp3', mimetype: 'audio/mpeg', bytes: data.length, ...meta, seconds,
      label: 'MP3 320 kbps', source: 'lossless'
    }
  }
  // Every source is asked for lossless, but one that only has AAC is passed on as it is, with its real name.
  if (source.format !== 'flac' && source.format !== 'm4a') throw new SongError('The source sent a file in a format that cannot be played.')
  if (source.format !== 'flac') {
    return { data: source.data, ext: 'm4a', mimetype: 'audio/mp4', bytes: source.bytes, ...meta, seconds, label: 'AAC', source: 'lossless' }
  }
  const data = tagsFit(header?.tags, meta)
    ? source.data
    : await tagFlac(source.data, meta).catch(() => { throw new SongError('The source sent a damaged FLAC file.') })
  if (data.length > MAX_BYTES) throw new SongError('That song is too big to send.', { tooBig: true })
  if (!source.fromCache || data !== source.data) await remember(track.videoId, { ...source, data })
  const depth = heard.bits || source.bitDepth, rate = heard.sampleRate || source.sampleRate
  const quality = [depth && `${depth}-bit`, rate && `${Math.round(rate / 100) / 10} kHz`].filter(Boolean).join('/')
  return {
    data, ext: 'flac', mimetype: 'audio/flac', bytes: data.length, ...meta, seconds,
    label: quality ? `FLAC ${quality}` : 'FLAC', source: 'lossless'
  }
}
