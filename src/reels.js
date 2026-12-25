import { execFile } from 'node:child_process'
import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const MAX_BYTES = 60_000_000
const MAX_SECONDS = 120
const PRIVATE_HOST = /^(localhost|.*\.local|.*\.internal)$|^(127|10|0)\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\.|^169\.254\.|^\[?::1\]?$|^\[?f[cd]/i
const INSTAGRAM = /(^|\.)instagram\.com$/
// Some sites don't report a length up front, so those are checked after the download.

/** A public web link to a video, or an error. Only plain https links; local and private addresses are refused. */
export function videoUrl(link) {
  const url = URL.canParse(link) ? new URL(link) : null
  if (!url || url.protocol !== 'https:' || url.username || url.password || PRIVATE_HOST.test(url.hostname)) {
    throw new Error('That is not a public video link.')
  }
  return url.href
}

/** Instagram share links only redirect to the real post, so follow that one redirect. */
async function resolveShare(url) {
  const { hostname, pathname } = new URL(url)
  if (!INSTAGRAM.test(hostname) || !pathname.startsWith('/share/')) return url
  const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10_000) })
  const target = response.headers.get('location')
  if (!target) throw new Error('That share link could not be opened. Ask for the normal link.')
  return videoUrl(new URL(target, url).href)
}

/** The length from the site's own info, or null when the site doesn't report one. */
async function lengthOf(url) {
  const { stdout } = await run('yt-dlp', ['--ignore-config', '--no-playlist', '--no-warnings', '--skip-download', '--print', '%(duration)s', '--', url], { timeout: 60_000 })
  const seconds = Number(stdout.trim())
  return Number.isFinite(seconds) ? seconds : null
}

/** Downloads a public video up to 2 minutes as an MP4 that phones can play. No account logins are used. */
export async function downloadReel(link) {
  const url = await resolveShare(videoUrl(link))
  const dir = await mkdtemp(path.join(tmpdir(), 'wa-reel-'))
  try {
    const known = await lengthOf(url).catch(error => { if (error.code === 'ENOENT') throw new Error('The downloader is not installed.'); return null })
    if (known > MAX_SECONDS) throw new Error('That video is longer than 2 minutes. Send a shorter one.')
    await run('yt-dlp', [
      '--ignore-config', '--no-playlist', '--no-warnings', '--quiet',
      '--max-filesize', String(MAX_BYTES),
      // H.264 plays everywhere. 720p keeps the file small enough to send quickly.
      // -S res counts the short side, so tall videos count as 720p too.
      '-f', 'bv*[vcodec^=avc]+ba[ext=m4a]/b[ext=mp4]/bv*[vcodec^=avc]/bv*[ext=mp4]/b', '-S', 'res:720',
      '--merge-output-format', 'mp4', '--postprocessor-args', 'Merger+ffmpeg_o:-movflags +faststart',
      '-o', path.join(dir, 'video.%(ext)s'), '--', url
    ], { timeout: 120_000 })
    const [file] = (await readdir(dir)).filter(name => name.endsWith('.mp4'))
    if (!file) throw new Error('That video could not be downloaded. It may be private, or the site may be blocking downloads right now.')
    const seconds = Number((await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path.join(dir, file)])).stdout)
    if (!(seconds <= MAX_SECONDS)) throw new Error('That video is longer than 2 minutes. Send a shorter one.')
    if ((await stat(path.join(dir, file))).size > MAX_BYTES) throw new Error('That one is too big to send.')
    return await readFile(path.join(dir, file))
  } catch (error) {
    if (error.stderr === undefined) throw error
    // The raw error holds local paths, and tool errors are passed on to Gemini, so only a short reason goes out.
    const reason = error.stderr.trim().split('\n').at(-1) || error.message
    console.error('yt-dlp:', reason)
    if (error.code === 'ENOENT') throw new Error('The downloader is not installed.')
    if (/requested format/i.test(error.stderr)) throw new Error('That video only comes in a format phones cannot play.')
    if (/no video/i.test(error.stderr)) throw new Error('That link has no video in it.')
    if (/login|private|sign in|age|members only|rate.?limit|not available|empty media|unsupported url/i.test(error.stderr)) {
      throw new Error('That video is private, age-restricted or blocked, or the site is limiting downloads right now.')
    }
    throw new Error('That video could not be downloaded.')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
