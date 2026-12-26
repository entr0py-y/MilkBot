import { config } from './config.js'

const MAX_BYTES = 5_000_000
const TIMEOUT = 10_000
const PER_SOURCE = 6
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
    .map(song => ({ kind: 'song', title: `${song.trackName} by ${song.artistName}`, url: song.previewUrl, search: `${song.trackName} ${song.artistName}` }))
}

/** Meme sounds and sound effects from Myinstants. It has no public API, so this reads the search page. */
async function memes(query) {
  const url = new URL('https://www.myinstants.com/en/search/')
  url.search = new URLSearchParams({ name: query })
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT) })
  if (response.status === 404) return []
  if (!response.ok) throw new Error(`Meme search answered ${response.status}`)
  const html = await response.text()
  return [...html.matchAll(/play\('(\/media\/sounds\/[^']+)'[\s\S]*?instant-link[^>]*>([^<]+)</g)].slice(0, PER_SOURCE)
    .map(([, path, title]) => ({ kind: 'meme', title: decode(title), url: new URL(path, url).href }))
}

/** Searches both sources. One of them being down doesn't stop the other. */
export async function searchSounds(query) {
  const results = await Promise.allSettled([songs(query), memes(query)])
  for (const { reason } of results) if (reason) console.error('Sound search:', reason.message)
  if (results.every(({ status }) => status === 'rejected')) throw new Error('Sound search is not working right now.')
  return results.flatMap(({ value }) => value ?? [])
}

export async function downloadSound({ url }) {
  const { protocol, hostname } = new URL(url)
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
