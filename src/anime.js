import { gifToMp4 } from './media.js'

const API = 'https://nekos.best/api/v2'
const MAX_GIF_BYTES = 6_000_000
const TIMEOUT = 10_000

/** Anime reaction commands and the past-tense verb used in the caption. */
export const REACTIONS = { kiss: 'kissed', hug: 'hugged', pat: 'patted' }

/** Fetches a random SFW anime reaction GIF from nekos.best and converts it to a WhatsApp looping MP4. */
export async function fetchAnimeGif(action, { get = fetch, convert = gifToMp4 } = {}) {
  if (!Object.hasOwn(REACTIONS, action)) throw new Error('Unknown anime reaction.')
  const response = await get(`${API}/${action}`, { signal: AbortSignal.timeout(TIMEOUT) })
  if (!response.ok) throw new Error(`Anime GIF API answered ${response.status}`)
  const payload = await response.json()
  const url = payload?.results?.[0]?.url
  if (!url) throw new Error('Anime GIF API returned no image.')
  const parsed = new URL(url)
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'nekos.best') throw new Error('Unexpected anime GIF host.')
  const file = await get(url, { signal: AbortSignal.timeout(TIMEOUT), redirect: 'error' })
  if (!file.ok) throw new Error(`Could not download anime GIF (${file.status}).`)
  const gif = Buffer.from(await file.arrayBuffer())
  if (!gif.length || gif.length > MAX_GIF_BYTES) throw new Error('Anime GIF is too big.')
  return convert(gif)
}
