import { gifToSticker } from './media.js'

const MAX_GIF_BYTES = 8_000_000
const LOOKUP = 4_000, DOWNLOAD = 10_000
/** For all of them together. The rest of the group is waiting too. */
const PATIENCE = 20_000
const HEADERS = { 'User-Agent': 'MilkBot/1.0' }

/** Anime reaction commands and the verb used when tagging someone. */
export const REACTIONS = {
  kiss: 'kissed', hug: 'hugged', pat: 'patted', punch: 'punched', kick: 'kicked',
  slap: 'slapped', bonk: 'bonked', cuddle: 'cuddled', bite: 'bit',
  cry: 'made {target} cry', blush: 'blushed at', wave: 'waved at'
}

/** Reactions that also make sense without tagging anyone. */
export const SOLO_REACTIONS = { cry: 'is crying', blush: 'is blushing', wave: 'waved at everyone' }

/** SFW anime GIF providers tried in order so one blocked host on mobile doesn't break the command. */
const SOURCES = [
  {
    name: 'gifukai',
    actions: ['kiss', 'hug', 'pat', 'punch', 'kick', 'slap', 'bonk', 'cuddle', 'bite', 'cry', 'blush', 'wave'],
    api: action => `https://api.gifukai.com/${action}`,
    pick: data => data?.url,
    hosts: ['cdn.gifukai.com']
  },
  {
    name: 'nekos.best',
    actions: ['kiss', 'hug', 'pat', 'punch', 'kick', 'slap', 'bonk', 'cuddle', 'bite', 'cry', 'blush', 'wave'],
    api: action => `https://nekos.best/api/v2/${action}`,
    pick: data => data?.results?.[0]?.url,
    hosts: ['nekos.best']
  },
  {
    name: 'nekos.life',
    actions: ['kiss', 'hug', 'pat', 'slap', 'cuddle'],
    api: action => `https://nekos.life/api/v2/img/${action}`,
    pick: data => data?.url,
    hosts: ['cdn.nekos.life']
  },
  {
    name: 'purrbot',
    actions: ['kiss', 'hug', 'pat', 'slap', 'cuddle', 'bite', 'cry', 'blush'],
    api: action => `https://api.purrbot.site/v2/img/sfw/${action}/gif`,
    pick: data => data?.link,
    hosts: ['cdn.purrbot.site']
  },
  // Last, because it often answers and then refuses the download.
  {
    name: 'otakugifs',
    actions: ['kiss', 'hug', 'pat', 'punch', 'slap', 'cuddle', 'bite', 'cry', 'blush', 'wave'],
    api: action => `https://api.otakugifs.xyz/gif?reaction=${action}`,
    pick: data => data?.url,
    hosts: ['cdn.otakugifs.xyz']
  }
]

/** Fetches a random SFW anime reaction GIF (with provider failover) and makes it an animated sticker. */
export async function fetchAnimeGif(action, { get = fetch, convert = gifToSticker, sources = SOURCES } = {}) {
  if (!Object.hasOwn(REACTIONS, action)) throw new Error('Unknown anime reaction.')
  const deadline = AbortSignal.timeout(PATIENCE), within = ms => AbortSignal.any([deadline, AbortSignal.timeout(ms)])
  let lastError
  for (const source of sources) {
    if (deadline.aborted) break
    if (source.actions && !source.actions.includes(action)) continue
    try {
      const response = await get(source.api(action), { headers: HEADERS, signal: within(LOOKUP) })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const url = source.pick(await response.json())
      if (!url) throw new Error('no image url')
      const parsed = new URL(url)
      if (parsed.protocol !== 'https:' || !source.hosts.includes(parsed.hostname)) throw new Error(`unexpected host ${parsed.hostname}`)
      const file = await get(url, { headers: HEADERS, signal: within(DOWNLOAD), redirect: 'error' })
      if (!file.ok) throw new Error(`download HTTP ${file.status}`)
      const gif = Buffer.from(await file.arrayBuffer())
      if (!gif.length || gif.length > MAX_GIF_BYTES) throw new Error('invalid GIF size')
      return await convert(gif)
    } catch (error) {
      lastError = error
      console.error(`Anime GIF (${source.name}, ${action}):`, error.cause?.code ?? error.message)
    }
  }
  throw lastError ?? new Error('Could not fetch an anime GIF right now.')
}
