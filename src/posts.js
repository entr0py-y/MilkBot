import { execFile } from 'node:child_process'
import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { toPhoto } from './media.js'
import { save } from './ytdlp.js'

const run = promisify(execFile)
const MAX_BYTES = 60_000_000
const MAX_SECONDS = 120
/** Only sites people really share from. A link to someone's own server would show them where this phone is. */
const SITES = /(^|\.)(?:instagram\.com|youtube\.com|youtu\.be|tiktok\.com|x\.com|twitter\.com|facebook\.com|fb\.com|fb\.watch|reddit\.com|redd\.it|pinterest\.(?:com|[a-z]{2}|com?\.[a-z]{2})|pin\.it|snapchat\.com|vimeo\.com|dailymotion\.com|dai\.ly|twitch\.tv|streamable\.com|bsky\.app|tumblr\.com|linkedin\.com)$/
/** Links that only lead on to the real post. */
const SHORT = /^(?:pin\.it|fb\.watch|redd\.it|v\.redd\.it)\/|^api\.pinterest\.com\/url_shortener\/|^(?:[a-z]+\.)?instagram\.com\/share\/|^(?:[a-z]+\.)?reddit\.com\/r\/[^/]+\/s\//
/** yt-dlp may only read these sites themselves, and never opens an address one of them sends it on to. Facebook's own share links need it to look. */
const ONLY_KNOWN = url => /(^|\.)facebook\.com$/.test(new URL(url).hostname) && new URL(url).pathname.startsWith('/share/') ? [] : ['--use-extractors', 'default,-generic']
const X = /(^|\.)(?:x|twitter)\.com$/
/** Sites where a post without a video is a photo. Elsewhere a picture would only be a video's cover. */
const HAS_PHOTOS = /(^|\.)(?:instagram\.com|x\.com|twitter\.com|pinterest\.[a-z.]+|pin\.it)$/
const PHOTO_HOSTS = /(^|\.)(?:fbcdn\.net|cdninstagram\.com|twimg\.com|pinimg\.com)$/
const MAX_PHOTO_BYTES = 12_000_000
const MAX_PHOTOS = 10
const MAX_VIDEOS = 3

/** A public link to a post on one of the known sites, or an error. Only plain https links. */
export function videoUrl(link) {
  const url = URL.canParse(link) ? new URL(link) : null
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.port) throw new Error('That is not a public video link.')
  if (!SITES.test(url.hostname)) throw new Error('I only download from known sites, like Instagram, YouTube, TikTok, X, Facebook, Reddit and Pinterest.')
  return url.href
}

/** Follows a short link to the real post, one step at a time and never off the known sites. */
export async function resolveShort(link, { fetchImpl = fetch } = {}) {
  let url = videoUrl(link)
  for (let step = 0; step < 4; step++) {
    const { hostname, pathname } = new URL(url)
    if (!SHORT.test(hostname + pathname)) return url
    const response = await fetchImpl(url, { redirect: 'manual', signal: AbortSignal.timeout(10_000) })
    const target = response.headers.get('location')
    if (!target) break
    url = videoUrl(new URL(target, url).href)
  }
  throw new Error('That short link could not be opened. Ask for the normal link.')
}

/** The short reason that may be passed on. The raw error holds local paths. */
function explain(error) {
  if (error.stderr === undefined) return error
  console.error('yt-dlp:', error.stderr.trim().split('\n').at(-1) || error.message)
  if (error.code === 'ENOENT') return new Error('The downloader is not installed.')
  if (/requested format/i.test(error.stderr)) return new Error('That video only comes in a format phones cannot play.')
  if (/login|private|protected|sign in|age|members only|rate.?limit|not available|unavailable|empty media|unsupported url/i.test(error.stderr)) {
    return new Error('That post is private, age-restricted or blocked, or the site is limiting downloads right now.')
  }
  return new Error('That post could not be downloaded.')
}

/** What a link leads to: a list of videos and photos, without downloading them yet. */
async function lookUp(url) {
  const { stdout } = await run('yt-dlp', ['--ignore-config', ...ONLY_KNOWN(url), '--no-warnings', '--quiet', '--ignore-no-formats-error', '--playlist-items', '1:15', '--dump-single-json', '--', url], { timeout: 60_000, maxBuffer: 60_000_000 })
  const info = JSON.parse(stdout)
  const photos = HAS_PHOTOS.test(new URL(url).hostname)
  return (info?.entries ?? [info]).flatMap((entry, index) => {
    if (entry?.formats?.length) return [{ kind: 'video', url, position: info.entries ? index + 1 : null, seconds: entry.duration ?? null }]
    return photos && entry?.thumbnail ? [{ kind: 'image', url: entry.thumbnail }] : []
  })
}

/** Photos on X. X itself only shows them to signed-in people, so this asks a public helper, which only gets the post's number. */
async function photosOnX(url) {
  const id = new URL(url).pathname.match(/\/status\/(\d+)/)?.[1]
  if (!id) return []
  try {
    const response = await fetch(`https://api.vxtwitter.com/Twitter/status/${id}`, { signal: AbortSignal.timeout(10_000), redirect: 'error' })
    if (!response.ok) return []
    const { mediaURLs = [] } = await response.json()
    return mediaURLs.filter(media => /^https:\/\/pbs\.twimg\.com\/media\//.test(media)).map(media => ({ kind: 'image', url: `${media.split('?')[0]}?name=large` }))
  } catch {
    return []
  }
}

async function fetchPhoto(link) {
  const { protocol, hostname } = new URL(link)
  if (protocol !== 'https:' || !PHOTO_HOSTS.test(hostname)) throw new Error('That photo is on an unknown site.')
  const response = await fetch(link, { signal: AbortSignal.timeout(20_000), redirect: 'error' })
  if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) throw new Error('That photo could not be downloaded.')
  const chunks = []
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.length
    if (size > MAX_PHOTO_BYTES) throw new Error('That photo is too big to send.')
    chunks.push(chunk)
  }
  return toPhoto(Buffer.concat(chunks))
}

/** One video as an MP4 that phones can play. `position` picks one out of a post with several. */
async function fetchVideo({ url, position, seconds }) {
  if (seconds > MAX_SECONDS) throw new Error('That video is longer than 2 minutes. Send a shorter one.')
  const dir = await mkdtemp(path.join(tmpdir(), 'wa-post-'))
  try {
    await save(dir, [
      ...ONLY_KNOWN(url),
      ...(position ? ['--playlist-items', String(position)] : ['--no-playlist']),
      '--max-filesize', String(MAX_BYTES),
      // H.264 plays everywhere. 720p keeps the file small enough to send quickly.
      // -S res counts the short side, so tall videos count as 720p too.
      '-f', 'bv*[vcodec^=avc]+ba[ext=m4a]/b[ext=mp4]/bv*[vcodec^=avc]/bv*[ext=mp4]/b', '-S', 'res:720',
      '--merge-output-format', 'mp4', '--postprocessor-args', 'Merger+ffmpeg_o:-movflags +faststart',
      '-o', path.join(dir, 'video.%(ext)s'), '--', url
    ], { timeout: 120_000 })
    const [file] = (await readdir(dir)).filter(name => name.endsWith('.mp4'))
    if (!file) throw new Error('That video could not be downloaded. It may be private, or the site may be blocking downloads right now.')
    // Some sites don't report a length up front.
    const length = Number((await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path.join(dir, file)])).stdout)
    if (!(length <= MAX_SECONDS)) throw new Error('That video is longer than 2 minutes. Send a shorter one.')
    if ((await stat(path.join(dir, file))).size > MAX_BYTES) throw new Error('That one is too big to send.')
    return await readFile(path.join(dir, file))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/**
 * Downloads everything in a public post, in order: [{ kind: 'image' | 'video', data }]. No account logins are used.
 * With several items, one that fails doesn't cost the others.
 */
export async function downloadPost(link) {
  const url = await resolveShort(link)
  try {
    let found = X.test(new URL(url).hostname) ? await photosOnX(url) : []
    if (!found.length) found = await lookUp(url)
    if (!found.length) throw new Error('That link has no photo or video in it.')

    const left = { image: MAX_PHOTOS, video: MAX_VIDEOS }
    const items = [], problems = []
    for (const { kind, ...source } of found.filter(({ kind }) => left[kind]-- > 0)) {
      try {
        items.push({ kind, data: await (kind === 'image' ? fetchPhoto(source.url) : fetchVideo(source)) })
      } catch (error) {
        problems.push(error)
      }
    }
    if (!items.length) throw problems[0]
    return items
  } catch (error) {
    throw explain(error)
  }
}
