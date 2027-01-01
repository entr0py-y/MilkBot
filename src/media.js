import { execFile, spawn } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import { isAnimatedWebp } from 'baileys'
import sharp from 'sharp'
import { captionSvg } from './caption.js'
import { converter } from './load.js'

const exec = promisify(execFile)
const run = (...about) => converter.count(exec(...about))
const SIZE = 512
const MAX_STATIC = 100_000
const MAX_ANIMATED = 500_000
// WhatsApp's sticker spec: at most 10 seconds and 256 KB. Phones play longer sounds as silence.
const MAX_SOUND_SECONDS = 10
const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 }

// Media comes from other people, so ffmpeg may only open plain media files, never playlists or URLs.
const safeInput = formats => ['-protocol_whitelist', 'file', '-format_whitelist', formats]
const SAFE_INPUT = safeInput('mov,mp4,m4a,3gp,3g2,mj2,ogg,wav,mp3,aac,matroska,webm,flac,aiff')

/** With an `overlay`, a PNG of our own, that is the second input. Without an `extension`, what comes out never touches the disk. */
async function ffmpeg(input, args, extension, inputArgs = [], timeout = 60_000, safe = SAFE_INPUT, overlay = null) {
  const dir = await mkdtemp(path.join(tmpdir(), 'wa-bot-'))
  try {
    const source = path.join(dir, 'in')
    const target = extension ? path.join(dir, `out.${extension}`) : 'pipe:1'
    const second = path.join(dir, 'over.png')
    await Promise.all([writeFile(source, input), overlay && writeFile(second, overlay)])
    const { stdout } = await run('ffmpeg', ['-v', 'error', '-nostdin', ...safe, ...inputArgs, '-i', source, ...(overlay ? [...safeInput('png_pipe'), '-i', second] : []), ...args, target], { timeout, ...(!extension && { encoding: 'buffer', maxBuffer: 200 * 1024 * 1024 }) })
    return extension ? await readFile(target) : stdout
  } catch (error) {
    // The raw error holds local paths, and tool errors are passed on to Gemini.
    console.error('ffmpeg:', error.stderr || error.message)
    throw new Error('That file could not be converted.')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/** How hard it tries to make a moving sticker small. The usual 4 takes over half as long again, for 5% less. */
const QUICK = ['-compression_level', '2']

const captionLayer = caption => sharp(Buffer.from(captionSvg(caption))).png().toBuffer()

/** About how big a webp of each quality is, next to one of quality 85. */
const WEIGHTS = [[85, 1], [80, 0.9], [60, 0.68], [40, 0.54], [25, 0.42], [10, 0.26]]

/**
 * The best quality that still fits, starting at `first`. When one is too big, the next is the one that should fit going by how far off it was,
 * as every try that gets thrown away is time someone waits. Null when it would have to look worse than `least`.
 */
export async function encode(render, limit, first = 85, least = 0) {
  let at = Math.max(0, WEIGHTS.findIndex(([quality]) => quality <= first)), output
  for (;;) {
    output = await render(WEIGHTS[at][0])
    if (output.length <= limit || at === WEIGHTS.length - 1) return output
    const fits = WEIGHTS.findIndex(([, weight], index) => index > at && output.length * weight / WEIGHTS[at][1] <= limit)
    at = fits < 0 ? WEIGHTS.length - 1 : fits
    if (WEIGHTS[at][0] < least) return null
  }
}

/** How hard sharp tries on a sticker that moves. The usual 4 takes almost twice as long, for a few percent less. */
export const MOVING = { effort: 2 }

/** What can move as plain pixels: every frame under the last one, 512 by 512, with 4 numbers for each. Nothing is made smaller and opened again on the way. */
export async function videoToPixels(video, { seconds = 6, fps = 12 } = {}) {
  return ffmpeg(video, [
    '-t', String(seconds), '-an',
    '-filter_complex', `[0:v:0]fps=${fps},scale=${SIZE}:${SIZE}:force_original_aspect_ratio=decrease,format=rgba,pad=${SIZE}:${SIZE}:-1:-1:color=0x00000000`,
    '-pix_fmt', 'rgba', '-f', 'rawvideo'
  ], null)
}

export async function imageToSticker(image, caption) {
  const square = await sharp(image).rotate()
    .resize(SIZE, SIZE, { fit: 'contain', background: CLEAR }).ensureAlpha().png().toBuffer()
  const layers = caption ? [{ input: await captionLayer(caption) }] : []
  return encode(quality => sharp(square).composite(layers).webp({ quality }).toBuffer(), MAX_STATIC)
}

export async function videoToSticker(video, caption) {
  const attempts = [[6, 15, 52], [6, 12, 40], [5, 10, 25], [4, 8, 12], [3, 8, 5]]
  // The text goes on in the same step. Opening the finished sticker again for it took longer than making it.
  const text = caption ? await captionLayer(caption) : null
  let output
  for (const [seconds, fps, quality] of attempts) {
    output = await ffmpeg(video, [
      '-t', String(seconds), '-an',
      '-filter_complex', `[0:v:0]fps=${fps},scale=${SIZE}:${SIZE}:force_original_aspect_ratio=decrease,format=rgba,pad=${SIZE}:${SIZE}:-1:-1:color=0x00000000${text ? '[v];[v][1:v]overlay=0:0:format=auto,format=rgba' : ''}`,
      '-c:v', 'libwebp_anim', ...QUICK, '-loop', '0', '-q:v', String(quality)
    ], 'webp', [], 60_000, SAFE_INPUT, text)
    if (output.length <= MAX_ANIMATED) break
  }
  return output
}

/** Pictures of our own, as plain pixels with 4 numbers each, one after the other as the kind of video WhatsApp plays as a GIF. They are made while it runs, so they never all sit in memory. */
export async function framesToGif(frames, { width, height, fps }) {
  const dir = await mkdtemp(path.join(tmpdir(), 'wa-bot-')), target = path.join(dir, 'out.mp4')
  try {
    const child = spawn('ffmpeg', ['-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${height}`, '-r', String(fps), '-i', 'pipe:0',
      '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'animation', '-crf', '25', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', target], { stdio: ['pipe', 'ignore', 'pipe'], timeout: 60_000 })
    let trouble = ''
    child.stderr.on('data', data => { trouble = (trouble + data).slice(-500) })
    const ended = new Promise((resolve, reject) => child.on('error', reject).on('close', code => code === 0 ? resolve() : reject(new Error(trouble || `ffmpeg ended with ${code}`))))
    // When ffmpeg is the one that stops, its own words say more than a broken pipe.
    const fed = pipeline(Readable.from(frames, { objectMode: true, highWaterMark: 1 }), child.stdin).catch(error => { child.kill(); return error })
    await converter.count(ended)
    const broken = await fed
    if (broken) throw broken
    return await readFile(target)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/** An anime GIF as an animated sticker. They are wide, so the sides are cut a bit, or it would be a thin strip in the middle. */
export async function gifToSticker(gif) {
  let output
  for (const [seconds, fps, quality] of [[5, 12, 45], [4, 10, 25], [3, 8, 8]]) {
    output = await ffmpeg(gif, [
      '-t', String(seconds), '-an',
      '-vf', `fps=${fps},crop='min(iw,ih*1.2)':'min(ih,iw*1.2)',scale=${SIZE}:${SIZE}:force_original_aspect_ratio=decrease,format=rgba,pad=${SIZE}:${SIZE}:-1:-1:color=0x00000000`,
      '-c:v', 'libwebp_anim', ...QUICK, '-loop', '0', '-q:v', String(quality)
    ], 'webp', [], 30_000, safeInput('gif'))
    if (output.length <= MAX_ANIMATED) return output
  }
  throw new Error('That GIF is too big for a sticker.')
}

async function captionAnimated(webp, caption, quality) {
  const input = await captionLayer(caption)
  return sharp(webp, { animated: true })
    .composite([{ input, tile: true, gravity: 'northwest' }]).webp({ quality, ...MOVING }).toBuffer()
}

/** An existing sticker is kept byte for byte unless a caption is added. */
export async function stickerToSticker(webp, caption) {
  if (!caption) return webp
  if (!isAnimatedWebp(webp)) return imageToSticker(webp, caption)
  const { width, pageHeight } = await sharp(webp, { animated: true }).metadata()
  if (width !== SIZE || pageHeight !== SIZE) {
    webp = await sharp(webp, { animated: true }).resize(SIZE, SIZE, { fit: 'contain', background: CLEAR }).webp().toBuffer()
  }
  return encode(quality => captionAnimated(webp, caption, quality), MAX_ANIMATED, webp.length > MAX_ANIMATED / 3 ? 60 : 85)
}

/**
 * Ogg Opus the way WhatsApp's sticker spec asks for it: mono, even loudness, no gaps in the timestamps, no metadata.
 * `start` and `seconds` pick a part.
 */
export async function toOpus(audio, { start = 0, seconds, max = MAX_SOUND_SECONDS } = {}) {
  // Aim just under the limit: Opus padding can otherwise tip a full clip over it.
  const length = Math.min(seconds > 0 ? seconds : max, max - 0.1)
  const opus = await ffmpeg(audio, [
    '-vn', '-map_metadata', '-1', '-ac', '1', '-af', 'loudnorm=I=-16:TP=-1.5,aresample=48000:async=1:first_pts=0',
    '-c:a', 'libopus', '-b:a', '48k'
  ], 'ogg', ['-ss', String(Math.max(0, start)), '-t', String(length)])
  // Starting past the end gives a file with headers and next to no audio.
  if (opus.length < 1500) throw new Error('There is no sound at that point. Use an earlier sound_start.')
  return opus
}

/** How many bits every sample of a sound really has. An MP3 or a voice note doesn't have any to lose, so 16 do, and 24 would only double the size. */
async function bitsOf(audio) {
  const dir = await mkdtemp(path.join(tmpdir(), 'wa-bot-'))
  try {
    const source = path.join(dir, 'in')
    await writeFile(source, audio)
    const { stdout } = await run('ffprobe', ['-v', 'error', ...SAFE_INPUT, '-select_streams', 'a:0', '-show_entries', 'stream=codec_name,bits_per_sample,bits_per_raw_sample', '-of', 'default=noprint_wrappers=1', source], { timeout: 20_000 })
    return /codec_name=(?:flac|alac|pcm_)/.test(stdout) && /bits_per_(?:raw_)?sample=(?:20|24|32)/.test(stdout) ? 24 : 16
  } catch {
    return 16
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

const tagsOf = ({ title, artist, album }) => Object.entries({ title, artist, album })
  .filter(([, value]) => value).flatMap(([key, value]) => ['-metadata', `${key}=${value}`])

/** A song as a 320 kbps MP3, with the name on it. */
export async function toMp3(audio, meta = {}) {
  return ffmpeg(audio, ['-vn', '-map_metadata', '-1', ...tagsOf(meta), '-c:a', 'libmp3lame', '-b:a', '320k', '-id3v2_version', '3'], 'mp3', [], 120_000)
}

/** An MP3 with our name on it instead of whatever it had. The audio is copied, never re-encoded. */
export async function tagMp3(audio, meta = {}) {
  return ffmpeg(audio, ['-vn', '-map_metadata', '-1', ...tagsOf(meta), '-c:a', 'copy', '-id3v2_version', '3'], 'mp3', [], 120_000)
}

/** A FLAC with its name on it. The audio is copied, never re-encoded. */
export async function tagFlac(audio, meta = {}) {
  return ffmpeg(audio, ['-map_metadata', '-1', ...tagsOf(meta), '-c:a', 'copy'], 'flac', [], 120_000)
}

/**
 * What a FLAC says about itself in its own header: { rate, channels, bits, seconds, tags }.
 * Null when the bytes aren't FLAC. Reading this is free, where probing needs a temp file.
 */
export function flacInfo(data) {
  if (data.subarray(0, 4).toString('latin1') !== 'fLaC') return null
  const out = { rate: 0, channels: 0, bits: 0, seconds: 0, tags: {} }
  let at = 4
  while (at + 4 <= data.length) {
    const head = data[at], type = head & 0x7f, length = data.readUIntBE(at + 1, 3), body = data.subarray(at + 4, at + 4 + length)
    if (body.length < length) break
    if (type === 0 && length >= 34) {
      const rate = (body[10] << 12) | (body[11] << 4) | (body[12] >> 4)
      const total = (body[13] & 0x0f) * 2 ** 32 + body.readUInt32BE(14)
      out.rate = rate
      out.channels = ((body[12] >> 1) & 0x07) + 1
      out.bits = (((body[12] & 0x01) << 4) | (body[13] >> 4)) + 1
      out.seconds = rate ? total / rate : 0
    } else if (type === 4 && length >= 8) {
      let p = 0
      try {
        const vendor = body.readUInt32LE(p); p += 4 + vendor
        if (p + 4 > body.length) throw new Error('short')
        const count = body.readUInt32LE(p); p += 4
        for (let n = 0; n < count && p + 4 <= body.length; n++) {
          const size = body.readUInt32LE(p); p += 4
          const line = body.subarray(p, p + size).toString('utf8'); p += size
          const [key, ...rest] = line.split('=')
          if (key && rest.length) out.tags[key.trim().toLowerCase()] = rest.join('=').trim()
        }
      } catch { /* a broken tag block is not a broken song */ }
    }
    if (head & 0x80) break
    at += 4 + length
  }
  return out
}

/**
 * A FLAC as ALAC in an m4a, with its tags and cover. Both keep every sample, and that is checked: the two are decoded and have to sound exactly the same,
 * bit for bit, or there is no file at all.
 */
export async function toAlac(flac) {
  const { bits = 0 } = flacInfo(flac) ?? {}
  if (!bits) throw new Error('That is not a flac file.')
  if (bits > 24) throw new Error('That flac has more than 24 bits, which alac cannot hold without losing some.')
  const dir = await mkdtemp(path.join(tmpdir(), 'wa-bot-'))
  try {
    const source = path.join(dir, 'in.flac'), target = path.join(dir, 'out.m4a'), options = { timeout: 180_000 }
    await writeFile(source, flac)
    const convert = cover => run('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...SAFE_INPUT, '-i', source, '-map', '0:a:0', ...cover, '-c:a', 'alac', '-movflags', '+faststart', target], options)
    // Some covers are in a format that an m4a can't have. The music matters more.
    await convert(['-map', '0:v?', '-c:v', 'copy', '-disposition:v', 'attached_pic']).catch(() => convert([]))
    const samples = async file => (await run('ffmpeg', ['-v', 'error', '-nostdin', ...SAFE_INPUT, '-i', file, '-map', '0:a:0', '-c:a', 'pcm_s32le', '-f', 'md5', '-'], options)).stdout.trim()
    const [before, after] = await Promise.all([source, target].map(samples))
    if (!before || before !== after) throw new Error('The samples are not the same.')
    return await readFile(target)
  } catch (error) {
    console.error('ALAC:', error.stderr || error.message)
    throw new Error('That flac could not be converted without losing something.')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/** What a recording really is: { codec, seconds, sampleRate, bits }, or nulls when it can't be read. */
export async function probeAudio(audio) {
  const dir = await mkdtemp(path.join(tmpdir(), 'wa-bot-'))
  try {
    const source = path.join(dir, 'in')
    await writeFile(source, audio)
    const { stdout } = await run('ffprobe', ['-v', 'error', ...SAFE_INPUT, '-show_entries', 'format=duration', '-show_entries', 'stream=codec_name,sample_rate,bits_per_raw_sample,bits_per_sample', '-of', 'json', source], { timeout: 30_000 })
    const info = JSON.parse(stdout), stream = info.streams?.[0] ?? {}
    return {
      codec: String(stream.codec_name ?? ''),
      seconds: Number(info.format?.duration) || 0,
      sampleRate: Number(stream.sample_rate) || 0,
      bits: Number(stream.bits_per_raw_sample || stream.bits_per_sample) || 0
    }
  } catch {
    return { codec: '', seconds: 0, sampleRate: 0, bits: 0 }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/** A still JPEG the model can look at. Animated stickers give their first frame. */
export const toModelImage = image =>
  sharp(image).rotate().resize(1024, 1024, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#fff' }).jpeg({ quality: 85 }).toBuffer()

/** What the model sees of a sticker. For an animated one, three moments side by side. */
export async function stickerPreview(webp) {
  const { pages = 1 } = await sharp(webp).metadata()
  if (pages < 2) return toModelImage(webp)
  const frames = [0, Math.floor(pages / 3), Math.floor(pages * 2 / 3)]
  const layers = await Promise.all(frames.map(async (page, index) => ({
    input: await sharp(webp, { page }).resize(320, 320, { fit: 'contain', background: '#fff' }).flatten({ background: '#fff' }).png().toBuffer(),
    left: index * 330,
    top: 0
  })))
  return sharp({ create: { width: 980, height: 320, channels: 3, background: '#888' } }).composite(layers).jpeg({ quality: 85 }).toBuffer()
}

/** A sticker back as a normal picture. Animated ones give their first frame. */
export const toPicture = webp => sharp(webp).png().toBuffer()

/** A downloaded photo in a size and format WhatsApp likes. */
export const toPhoto = image =>
  sharp(image).rotate().resize(2048, 2048, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer()

const AUDIO_EXT = /\.(?:flac|alac|m4a|mp3|wav|ogg|opus|aac|aiff|aif)$/i
const AUDIO_MIMES = new Set(['application/ogg', 'application/flac', 'application/x-flac'])

/** Whether a WhatsApp document is a recording, which /transcribe can listen to. */
export function isAudioDocument({ mimetype = '', fileName = '' } = {}) {
  const mime = mimetype.split(';')[0].trim().toLowerCase()
  return mime.startsWith('audio/') || AUDIO_MIMES.has(mime) || AUDIO_EXT.test(fileName.trim())
}
