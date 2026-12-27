import { randomInt } from 'node:crypto'
import { coreOf, wordsOf } from './songs.js'

/** Lossless songs are bigger than voice notes, so they get a higher cap than normal media. */
export const MAX_LOSSLESS_BYTES = 50_000_000
const TIMEOUT = 9000
/** The big lists on the shelf may take longer. What isn't there in time is used by the next search. */
const SHELF_TIMEOUT = 40_000
/** The Archive often gives less than 1 MB per second. */
const DOWNLOAD_TIMEOUT = 180_000
/** How many releases and concerts each search gives, and how many are opened at once. More than that, and the Archive starts to refuse. */
const CANDIDATES = 4
const AT_ONCE = 4
const MAX_REDIRECTS = 3
const [SHORTEST, LONGEST] = [15, 900]
const REDIRECTS = new Set([301, 302, 303, 307, 308])

const AUDIO_EXT = /\.(?:flac|alac|m4a|mp3|wav|ogg|opus|aac|aiff|aif)$/i
const STRIP_EXT = /\.(?:flac|alac|m4a|mp3|wav|ogg|opus|aac|aiff|aif|mp4|mkv|webm|3gp|mov)$/i
const AUDIO_MIMES = new Set(['application/ogg', 'application/flac', 'application/x-flac'])
const isArchiveHost = host => host === 'archive.org' || host.endsWith('.archive.org')
const isIdentifier = id => /^[\w.-]+$/.test(id ?? '') && id !== '.' && id !== '..' && !id.includes('..')

const textOf = value => (Array.isArray(value) ? value.join(', ') : String(value ?? '')).replace(/\s+/g, ' ').trim()

/** Whether a WhatsApp document is an audio file worth converting with /flac or /alac. */
export function isAudioDocument({ mimetype = '', fileName = '' } = {}) {
  const mime = mimetype.split(';')[0].trim().toLowerCase()
  return mime.startsWith('audio/') || AUDIO_MIMES.has(mime) || AUDIO_EXT.test(fileName.trim())
}

/** Safe WhatsApp document filename with the target extension. */
export function cleanFileName(name, extension) {
  const stem = String(name ?? '')
    .replace(STRIP_EXT, '')
    .replace(/[^\p{L}\p{M}\p{N} ._-]/gu, '')
    .replace(/\s+/g, ' ')
    .replace(/^[ ._]+/, '')
    .slice(0, 80)
    .trim() || 'audio'
  return `${stem}.${extension}`
}

export const audioMimeOf = extension => extension === 'flac' ? 'audio/flac' : 'audio/mp4'

/**
 * Recordings that were made to be free, checked by hand: Musopen's orchestras and Chopin, Kimiko Ishizaka's Bach, and an album Nine Inch Nails
 * gave away. The Archive's search doesn't look at single tracks, so these are looked through here.
 */
const SHELF = ['MusopenCollectionAsFlac', 'musopen-chopin-complete-works-flac', 'OpenGoldbergVariations', 'bach-well-tempered-clavier-book-1', 'nineinchnails_ghosts_I_IV']
/** Netlabels release their own music under Creative Commons. */
const LABELS = 'mediatype:audio AND format:Flac AND licenseurl:*creativecommons.org* AND (collection:netlabels OR creator:"Kevin MacLeod")'
/** The Live Music Archive has concerts of bands that allow it. */
const CONCERTS = 'mediatype:etree AND format:Flac AND -collection:stream_only'
const FIELDS = ['identifier', 'title', 'creator', 'licenseurl', 'collection', 'subject', 'mediatype', 'downloads']
const FILLER = new Set('a an the of in on by song music flac alac full live version hd please'.split(' '))

const namesIn = value => [value ?? []].flat().map(name => String(name).toLowerCase())
/**
 * Whether something may really be shared. Anyone can upload a famous album and call it Creative Commons, and people do, so the license alone
 * says nothing. It has to come from one of the sources above.
 */
export function isTrusted({ identifier = '', creator = '', licenseurl = '', collection = [], mediatype = '' } = {}) {
  if (!isIdentifier(identifier)) return false
  if (SHELF.includes(identifier)) return true
  const collections = namesIn(collection)
  if (mediatype === 'etree') return !collections.includes('stream_only')
  return /^https?:\/\/(?:www\.)?creativecommons\.org\/(?:licenses|publicdomain)\//i.test(String(licenseurl).trim()) &&
    (collections.includes('netlabels') || textOf(creator).toLowerCase() === 'kevin macleod')
}

/** What a track may be used for, in a few letters. */
export function licenseLabel({ licenseurl = '', mediatype = '' } = {}) {
  const url = String(licenseurl).toLowerCase(), [, terms, version] = /creativecommons\.org\/licenses\/([a-z-]+)\/([\d.]+)/.exec(url) ?? []
  if (terms) return `CC ${terms.toUpperCase()} ${version}`
  if (url.includes('publicdomain/zero')) return 'CC0'
  if (url.includes('publicdomain')) return 'Public Domain'
  return mediatype === 'etree' ? 'Live Music Archive' : ''
}

/** The words that say what someone is looking for. */
const tellingWords = query => { const all = wordsOf(query).slice(0, 10), telling = all.filter(word => !FILLER.has(word)); return telling.length ? telling : all }
/** Only plain words get into a search, in quotes, so nothing in them can change what it looks for. */
export const archiveQuery = (source, terms, field = '') => `${source} AND ${terms.map(term => `${field}"${term}"`).join(' AND ')}`
/** Names without the notes tapers put behind them, like "Billie Jean # >". */
const tidy = value => textOf(value).replace(/[\s#*>^%$@~+\\/|-]+$/, '').trim()

function secondsOf(length) {
  const raw = String(length ?? '').trim()
  if (/^\d+(?:\.\d+)?$/.test(raw)) return Math.round(Number(raw))
  if (/^\d+(?::\d\d){1,2}$/.test(raw)) return raw.split(':').reduce((sum, part) => sum * 60 + Number(part), 0)
  return 0
}
/** "02_Some_Song.flac" is "Some Song", but "gd77-05-08d1t02.flac" is nothing to go by. */
const titleFromFile = name => {
  const stem = name.replace(/^.*\//, '').replace(/\.flac$/i, '').replace(/_+/g, ' ').replace(/^\d{1,3}[\s.-]+/, '').trim()
  return /[a-z]{3,}.*[\s-]/i.test(stem) && !/\d{2,4}-\d\d-\d\d|d\d+t\d+/i.test(stem) ? stem : ''
}

/** The songs in a release or a concert that can be sent: the right size and length, and with a name. */
export function tracksOf(files, doc) {
  if (!isTrusted(doc)) return []
  return (files ?? []).flatMap(file => {
    const name = String(file?.name ?? ''), bytes = Number(file?.size ?? 0), seconds = secondsOf(file?.length), title = tidy(file?.title) || titleFromFile(name)
    if (!/\.flac$/i.test(name) || name.startsWith('/') || name.includes('..') || name.includes('\\') || !title) return []
    if (!bytes || bytes > MAX_LOSSLESS_BYTES || (seconds && (seconds < SHORTEST || seconds > LONGEST))) return []
    return [{
      identifier: doc.identifier, fileName: name, title, artist: tidy(file.artist) || tidy(file.creator) || tidy(doc.creator), album: textOf(doc.title), license: licenseLabel(doc),
      url: `https://archive.org/download/${encodeURIComponent(doc.identifier)}/${name.split('/').map(encodeURIComponent).join('/')}`,
      sourceUrl: `https://archive.org/details/${encodeURIComponent(doc.identifier)}`,
      style: new Set(wordsOf(`${textOf(doc.subject)} ${textOf(doc.title)}`)), bytes, seconds, downloads: Number(doc.downloads ?? 0), isShelf: SHELF.includes(doc.identifier)
    }]
  })
}

/**
 * The track someone means, or null. Best is one that's called that, by whoever they named with it. A name on its own gets one of that artist's
 * songs, and a style, like "ambient piano", one of the most popular ones.
 */
export function pickTrack(tracks, words, random = randomInt) {
  const named = [], byArtist = [], inStyle = []
  for (const track of tracks) {
    const title = (track.isShelf ? wordsOf : coreOf)(track.title).filter(word => words.includes(word) || !/^\d+$/.test(word)), artist = wordsOf(track.artist), from = new Set([...artist, ...wordsOf(track.album), ...wordsOf(track.title)])
    const asked = words.filter(word => title.includes(word)).length, extra = title.filter(word => !words.includes(word)).length
    // "Hallelujah I Love Her So" isn't "Hallelujah". Names of classical pieces are always long.
    if (asked && words.every(word => from.has(word)) && (track.isShelf || extra <= Math.max(1, asked / 2)) && !` ${artist.join(' ')} `.includes(` ${words.join(' ')} `)) named.push({ track, asked, extra })
    else if (` ${artist.join(' ')} `.includes(` ${words.join(' ')} `)) byArtist.push(track)
    else if (!asked && words.every(word => track.style.has(word))) inStyle.push(track)
  }
  if (named.length) return named.sort((a, b) => b.track.isShelf - a.track.isShelf || b.asked - a.asked || a.extra - b.extra || b.track.downloads - a.track.downloads)[0].track
  const popular = (byArtist.length ? byArtist : inStyle).sort((a, b) => b.downloads - a.downloads).slice(0, 30)
  return popular.length ? popular[random(popular.length)] : null
}

/** Whether a track is the song that was asked for, and not just something in that style. */
const coversAll = (track, words) => { const from = new Set([...wordsOf(track.title), ...wordsOf(track.artist), ...wordsOf(track.album)]); return words.every(word => from.has(word)) && words.some(word => wordsOf(track.title).includes(word)) }

async function fetchJson(url, fetchImpl, timeout = TIMEOUT) {
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(timeout), redirect: 'error' })
  if (!response.ok) throw new Error(`the Archive answered ${response.status}`)
  return response.json()
}

/** Finds songs on the Internet Archive that may be shared. The shelf is only fetched once. */
export function createFinder({ fetchImpl = fetch, random = randomInt } = {}) {
  const shelf = new Map()
  const look = async (doc, timeout) => {
    const { files, metadata = {} } = await fetchJson(`https://archive.org/metadata/${encodeURIComponent(doc.identifier)}`, fetchImpl, timeout)
    return tracksOf(files, { ...metadata, ...doc })
  }
  function fromShelf(identifier) {
    if (!shelf.has(identifier)) {
      const loading = look({ identifier }, SHELF_TIMEOUT)
      shelf.set(identifier, loading)
      loading.catch(() => shelf.delete(identifier))
    }
    let timer
    return Promise.race([shelf.get(identifier), new Promise(resolve => { timer = setTimeout(resolve, TIMEOUT, []) })]).finally(() => clearTimeout(timer))
  }
  const search = async (source, terms, field = '') => {
    const params = new URLSearchParams({ q: archiveQuery(source, terms, field), output: 'json', rows: String(CANDIDATES), 'sort[]': 'downloads desc' })
    for (const name of FIELDS) params.append('fl[]', name)
    return ((await fetchJson(`https://archive.org/advancedsearch.php?${params}`, fetchImpl)).response?.docs ?? []).filter(isTrusted)
  }
  /** What worked out of several things at once. The rest is only worth a note, unless nothing did. */
  async function settle(work, tried) {
    const results = await Promise.allSettled(work), failed = results.filter(({ reason }) => reason)
    if (failed.length) console.error(`Archive: ${failed.length} of ${results.length} ${tried} failed (${failed[0].reason.message})`)
    if (results.length && failed.length === results.length) throw new Error('That archive search is not working right now.')
    return results.filter(({ reason }) => !reason).map(({ value }) => value)
  }

  return async function find(query) {
    const all = wordsOf(String(query ?? '')).slice(0, 10), words = tellingWords(String(query ?? ''))
    if (!words.length) return null
    const onShelf = settle(SHELF.map(fromShelf), 'shelves').then(lists => lists.flat(), () => [])
    // The songs of a concert are listed in its description, so the exact name finds the ones where it was played.
    const lists = await settle([...(all.length > 1 ? [search(CONCERTS, [all.join(' ')])] : []), search(CONCERTS, words), search(LABELS, words), search(LABELS, words, 'subject:')], 'searches')
    // One from each search in turn, so every kind of source gets a look.
    const docs = [...new Map(Array.from({ length: CANDIDATES }, (_, place) => lists.map(list => list[place])).flat().filter(Boolean).map(doc => [doc.identifier, doc])).values()]
    const tracks = await onShelf
    for (let from = 0; ; from += AT_ONCE) {
      const best = pickTrack(tracks, words, random)
      // Good enough to stop looking: everything they typed is in it.
      if (from >= docs.length || (best && coversAll(best, words))) return best
      tracks.push(...(await settle(docs.slice(from, from + AT_ONCE).map(doc => look(doc)), 'releases').catch(error => { if (from + AT_ONCE >= docs.length && !tracks.length) throw error; return [] })).flat())
    }
  }
}

/** Downloads a FLAC file strictly from archive.org HTTPS hosts, following redirects inside that host family. */
export async function downloadFlac(track, { maxBytes = MAX_LOSSLESS_BYTES, fetchImpl = fetch } = {}) {
  let current = track?.url
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let parsed
    try { parsed = new URL(current) } catch { throw new Error('That sound is on an unknown site.') }
    if (parsed.protocol !== 'https:' || !isArchiveHost(parsed.hostname)) throw new Error('That sound is on an unknown site.')
    const response = await fetchImpl(parsed.href, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT), redirect: 'manual' })
    if (REDIRECTS.has(response.status)) {
      const next = response.headers.get('location')
      if (!next) throw new Error('That track could not be downloaded right now.')
      current = new URL(next, parsed).href
      continue
    }
    if (!response.ok) throw new Error('That track could not be downloaded right now.')
    const declared = Number(response.headers.get('content-length') ?? 0)
    if (declared > maxBytes) throw new Error('That audio file is too big. Try a shorter one.')
    const chunks = []
    let size = 0
    for await (const chunk of response.body) {
      size += chunk.length
      if (size > maxBytes) throw new Error('That audio file is too big. Try a shorter one.')
      chunks.push(chunk)
    }
    if (!size) throw new Error('That track could not be downloaded right now.')
    return Buffer.concat(chunks)
  }
  throw new Error('That track could not be downloaded right now.')
}
