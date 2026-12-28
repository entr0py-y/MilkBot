import { execFile } from 'node:child_process'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { config } from './config.js'

const run = promisify(execFile)
const TIMEOUT = 6000
const LISTED = 8
const MAX_PICTURE = 60_000
/** Longer than this isn't a sound effect any more. */
export const MAX_EFFECT = 20

/** Every part with this name in an answer, wherever YouTube put it this time. */
function* partsOf(answer, name) {
  if (!answer || typeof answer !== 'object') return
  if (answer[name]) yield answer[name]
  else for (const part of Object.values(answer)) yield* partsOf(part, name)
}
const textOf = part => (part?.simpleText ?? part?.runs?.map(({ text }) => text).join('') ?? '').replace(/\s+/g, ' ').trim()
const secondsOf = length => /^\d+(?::\d\d){1,2}$/.test(length) ? length.split(':').reduce((sum, each) => sum * 60 + Number(each), 0) : 0
/** "3.7B plays" as a number. */
const countOf = text => {
  const [, number, unit] = /^([\d.,]+)([KMB]?)\b/i.exec(text) ?? []
  return number ? Number(number.replace(/,/g, '')) * { '': 1, k: 1e3, m: 1e6, b: 1e9 }[unit.toLowerCase()] : 0
}
const isId = id => /^[\w-]{11}$/.test(id ?? '')
const linkTo = id => `https://youtu.be/${id}`

async function search(host, client, query, params) {
  const response = await fetch(`https://${host}/youtubei/v1/search?prettyPrint=false`, {
    method: 'POST',
    signal: AbortSignal.timeout(TIMEOUT),
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query, params, context: { client: { ...client, hl: 'en', gl: config.musicCountry } } })
  })
  if (!response.ok) throw new Error(`${host} answered ${response.status}`)
  return response.json()
}

/** Songs on YouTube Music, best first: { id, title, artist, album, length, seconds, plays, link }. Only searches, nothing is downloaded. */
export async function searchMusic(query) {
  const answer = await search('music.youtube.com', { clientName: 'WEB_REMIX', clientVersion: '1.20250101.01.00' }, query, 'EgWKAQIIAWoKEAkQBRAKEAMQBA==')
  const found = []
  for (const item of partsOf(answer, 'musicResponsiveListItemRenderer')) {
    const id = item.playlistItemData?.videoId, [title, about = '', plays = ''] = (item.flexColumns ?? []).map(column => textOf(column.musicResponsiveListItemFlexColumnRenderer?.text))
    // "ATV" is a song as it was released. When there are none, it fills the list up with any kind of video.
    const [{ musicVideoType: type } = {}] = partsOf(item.overlay, 'watchEndpointMusicConfig')
    if (!isId(id) || !title || type !== 'MUSIC_VIDEO_TYPE_ATV') continue
    const facts = about.split(' • '), length = facts.at(-1)
    found.push({ id, title, artist: facts[0], album: facts.length > 2 ? facts[1] : '', length, seconds: secondsOf(length), plays: countOf(plays), link: linkTo(id) })
    if (found.length === LISTED) break
  }
  return found
}

/** Any videos on YouTube, best first: { id, title, by, length, seconds, views, trust, link }. */
export async function searchVideos(query) {
  // The parameter leaves out channels and playlists.
  const answer = await search('www.youtube.com', { clientName: 'WEB', clientVersion: '2.20250101.00.00' }, query, 'EgIQAQ==')
  const found = []
  for (const item of partsOf(answer, 'videoRenderer')) {
    const id = item.videoId, title = textOf(item.title), length = textOf(item.lengthText), badge = item.ownerBadges?.[0]?.metadataBadgeRenderer?.style ?? ''
    if (!isId(id) || !title) continue
    found.push({
      id, title, by: textOf(item.ownerText), length, seconds: secondsOf(length), views: countOf(textOf(item.shortViewCountText)),
      // The artist's own channel, or at least one YouTube checked, like a label.
      trust: badge.endsWith('ARTIST') ? 3 : badge.endsWith('VERIFIED') ? 2 : 0, link: linkTo(id)
    })
    if (found.length === LISTED) break
  }
  return found
}

/** A video's name, maker and length, or null. A link alone says none of this. */
export async function videoInfo(id) {
  const response = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
    method: 'POST',
    signal: AbortSignal.timeout(TIMEOUT),
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ videoId: id, context: { client: { clientName: 'WEB', clientVersion: '2.20250101.00.00', hl: 'en', gl: config.musicCountry } } })
  })
  if (!response.ok) return null
  const { title, author = '', lengthSeconds } = (await response.json()).videoDetails ?? {}
  if (!title) return null
  const artist = author.replace(/\s*-\s*topic$/i, '').replace(/\s*VEVO$/i, '')
  // "Ed Sheeran - Shape of You (Official Video)" on their own channel is just the song.
  const isLed = title.toLowerCase().startsWith(`${artist.toLowerCase()} - `)
  return { title: isLed ? title.slice(artist.length + 3) : title, artist, seconds: Number(lengthSeconds) || 0 }
}

/** What makes a link show up in the chat with a title and its own picture. */
export async function previewOf({ id, title, by, length, link }) {
  const picture = await fetch(`https://i.ytimg.com/vi/${id}/mqdefault.jpg`, { signal: AbortSignal.timeout(4000), redirect: 'error' })
    .then(async response => response.ok ? Buffer.from(await response.arrayBuffer()) : null).catch(() => null)
  return { 'canonical-url': link, 'matched-text': link, title, description: [by, length].filter(Boolean).join(' · '), ...(picture?.length && picture.length <= MAX_PICTURE && { jpegThumbnail: picture }) }
}

/** The sound of a short effect. The limit is checked again on the video itself, so this can never get a whole song. */
export async function fetchEffect(link) {
  const dir = await mkdtemp(path.join(tmpdir(), 'wa-effect-'))
  try {
    await run('yt-dlp', [
      '--ignore-config', '--no-warnings', '--quiet', '--no-playlist', '--match-filters', `duration<=${MAX_EFFECT}`, '--max-filesize', '5M',
      '-f', 'ba[ext=m4a]/ba/b', '-o', path.join(dir, 'sound.%(ext)s'), '--', link
    ], { timeout: 45_000 })
    const [file] = await readdir(dir)
    return file ? await readFile(path.join(dir, file)) : null
  } catch (error) {
    console.error('yt-dlp:', error.stderr?.trim().split('\n').at(-1) || error.message)
    return null
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
