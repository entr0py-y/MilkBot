import { execFile } from 'node:child_process'
import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const MAX_BYTES = 60_000_000

/** A clean Instagram post link without tracking, or an error for anything else. */
export function reelUrl(link) {
  const url = URL.canParse(link) ? new URL(link) : null
  const isInstagram = url?.protocol === 'https:' && ['instagram.com', 'www.instagram.com', 'm.instagram.com'].includes(url.hostname)
  const isPost = /^\/(?:[\w.]+\/)?(?:reels?|p|tv|share)\/[\w-]+(?:\/[\w-]+)?\/?$/.test(url?.pathname ?? '')
  if (!isInstagram || !isPost) throw new Error('That is not an Instagram reel or video link.')
  return `https://www.instagram.com${url.pathname}`
}

/** Links from the share button only redirect to the real one. */
async function resolveShare(link) {
  if (!/\/share\//.test(link)) return link
  const response = await fetch(link, { redirect: 'manual', signal: AbortSignal.timeout(10_000) })
  const target = response.headers.get('location')
  if (!target) throw new Error('That share link could not be opened. Ask for the normal reel link.')
  return reelUrl(new URL(target, link).href)
}

/** Downloads a public reel as an MP4 that phones can play. No Instagram login is used. */
export async function downloadReel(link) {
  const url = await resolveShare(reelUrl(link))
  const dir = await mkdtemp(path.join(tmpdir(), 'wa-reel-'))
  try {
    await run('yt-dlp', [
      '--ignore-config', '--no-playlist', '--no-warnings', '--quiet', '--use-extractors', 'instagram',
      '--match-filters', 'duration<?900', '--max-filesize', String(MAX_BYTES),
      // H.264 plays everywhere. 720p keeps the file small enough to send quickly.
      '-f', 'bv*[vcodec^=avc]+ba[ext=m4a]/b[ext=mp4]/bv*[vcodec^=avc]/bv*[ext=mp4]', '-S', 'res:720',
      '--merge-output-format', 'mp4', '--postprocessor-args', 'Merger+ffmpeg_o:-movflags +faststart',
      '-o', path.join(dir, 'reel.%(ext)s'), '--', url
    ], { timeout: 90_000 })
    const [file] = (await readdir(dir)).filter(name => name.endsWith('.mp4'))
    if (!file) throw new Error('That one is too long or too big to send.')
    if ((await stat(path.join(dir, file))).size > MAX_BYTES) throw new Error('That one is too big to send.')
    return await readFile(path.join(dir, file))
  } catch (error) {
    if (error.stderr === undefined) throw error
    // The raw error holds local paths, and tool errors are passed on to Gemini.
    console.error('yt-dlp:', error.stderr.trim().split('\n').at(-1) || error.message)
    if (error.code === 'ENOENT') throw new Error('The downloader is not installed.')
    if (/no video/i.test(error.stderr)) throw new Error('That post has no video in it.')
    if (/login|private|rate.?limit|not available|empty media/i.test(error.stderr)) throw new Error('Instagram would not give that one up. It is private, deleted, or Instagram is limiting downloads right now.')
    throw new Error('That reel could not be downloaded.')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
