import { config } from './config.js'
import { findSongs, wordsOf } from './songs.js'
import { fetchEffect, MAX_EFFECT, searchVideos } from './youtube.js'

const MAX_BYTES = 5_000_000
const TIMEOUT = 10_000
const PER_SOURCE = 6
/** Myinstants doesn't put the closest name first, so more of its page is read. */
const READ = 24
const MAX_QUERY = 200
const AUDIO_HOSTS = ['www.myinstants.com']
const isAudioHost = host => AUDIO_HOSTS.includes(host) || host.endsWith('.itunes.apple.com')

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const decode = text => text
  .replace(/&#(x?)([0-9a-f]+);/gi, (_, hex, code) => String.fromCodePoint(parseInt(code, hex ? 16 : 10)))
  .replace(/&(\w+);/g, (all, name) => ENTITIES[name] ?? all).trim()

/** 30 second previews from Apple's public song search. */
async function songs(query) {
  const url = new URL('https://itunes.apple.com/search')
  url.search = new URLSearchParams({ term: query, media: 'music', entity: 'song', limit: String(PER_SOURCE), country: config.musicCountry })
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT) })
  if (!response.ok) throw new Error(`Song search answered ${response.status}`)
  const { results } = await response.json()
  return results.filter(song => song.previewUrl)
    .map(song => ({ kind: 'song', title: `${song.trackName} by ${song.artistName}`, track: song.trackName, artist: song.artistName, album: song.collectionName ?? '', seconds: Math.round((song.trackTimeMillis ?? 0) / 1000), url: song.previewUrl, search: `${song.trackName} ${song.artistName}` }))
}

/** Meme sounds and sound effects from Myinstants. It has no public API, so this reads the search page. */
async function memes(query) {
  const url = new URL('https://www.myinstants.com/en/search/')
  url.search = new URLSearchParams({ name: query })
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT) })
  if (response.status === 404) return []
  if (!response.ok) throw new Error(`Meme search answered ${response.status}`)
  const html = await response.text()
  return [...html.matchAll(/play\('(\/media\/sounds\/[^']+)'[\s\S]*?instant-link[^>]*>([^<]+)</g)].slice(0, READ)
    .map(([, path, title]) => ({ kind: 'meme', title: decode(title), url: new URL(path, url).href }))
}

/** Words in a search for a sound that say nothing about which one. */
const FILLER = new Set('a an the of sound sounds effect effects sfx meme memes noise'.split(' '))

/** Meme sounds, the closest name first. What Myinstants doesn't have may be a short sound effect on YouTube. */
async function findMemes(query, { instants = memes, videos = searchVideos } = {}) {
  const all = wordsOf(query), telling = all.filter(word => !FILLER.has(word)), wanted = telling.length ? telling : all
  /** How many of the words are in a title. "vineboom" is all of "Vine Boom". */
  const hits = ({ title }) => { const words = wordsOf(title); return words.join('').includes(wanted.join('')) ? wanted.length : wanted.filter(word => words.includes(word)).length }
  const found = await instants(query).catch(error => { console.error('Meme search:', error.message); return null })
  // Its search mixes in sounds that only share one of the words, or none.
  const sorted = (found ?? []).toSorted((a, b) => hits(b) - hits(a)).slice(0, PER_SOURCE)
  if (sorted.length && hits(sorted[0])) return sorted
  const effects = await videos(`${query} sound effect`).catch(error => { if (!found) throw error; return [] })
  const short = effects.filter(video => video.seconds > 0 && video.seconds <= MAX_EFFECT && hits(video)).slice(0, 3).map(({ title, link }) => ({ kind: 'meme', title, url: link }))
  return short.length ? short : sorted
}

/** Searches for songs, meme sounds, or both. One of them being down doesn't stop the other. `sources` are for tests. */
export async function searchSounds(text, kind = '', sources = {}) {
  const query = text.slice(0, MAX_QUERY)
  const results = await Promise.allSettled([kind !== 'meme' && findSongs(query, { apple: songs, ...sources }), kind !== 'song' && findMemes(query, sources)].filter(Boolean))
  for (const { reason } of results) if (reason) console.error('Sound search:', reason.message)
  if (results.every(({ status }) => status === 'rejected')) throw new Error('Sound search is not working right now.')
  return results.flatMap(({ value }) => value ?? [])
}

export async function downloadSound({ url }) {
  const { protocol, hostname } = new URL(url)
  if (protocol === 'https:' && hostname === 'youtu.be') {
    const effect = await fetchEffect(url)
    if (!effect) throw new Error('That sound could not be downloaded. Try another result.')
    return effect
  }
  if (protocol !== 'https:' || !isAudioHost(hostname)) throw new Error('That sound is on an unknown site.')
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT), redirect: 'error' })
  if (!response.ok) throw new Error('That sound could not be downloaded. Try another result.')
  const chunks = []
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.length
    if (size > MAX_BYTES) throw new Error('That sound file is too big. Try another result.')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}
