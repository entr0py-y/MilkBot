import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { isAnimatedWebp } from 'baileys'
import sharp from 'sharp'

const run = promisify(execFile)
const SIZE = 512
const MAX_STATIC = 100_000
const MAX_ANIMATED = 500_000
// WhatsApp's sticker spec: at most 10 seconds and 256 KB. Phones play longer sounds as silence.
const MAX_SOUND_SECONDS = 10
const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 }

// Media comes from other people, so ffmpeg may only open plain media files, never playlists or URLs.
const SAFE_INPUT = [
  '-protocol_whitelist', 'file',
  '-format_whitelist', 'mov,mp4,m4a,3gp,3g2,mj2,ogg,wav,mp3,aac,matroska,webm'
]

async function ffmpeg(input, args, extension, inputArgs = []) {
  const dir = await mkdtemp(path.join(tmpdir(), 'wa-bot-'))
  try {
    const source = path.join(dir, 'in')
    const target = path.join(dir, `out.${extension}`)
    await writeFile(source, input)
    await run('ffmpeg', ['-v', 'error', '-nostdin', ...SAFE_INPUT, ...inputArgs, '-i', source, ...args, target], { timeout: 60_000 })
    return await readFile(target)
  } catch (error) {
    // The raw error holds local paths, and tool errors are passed on to Gemini.
    console.error('ffmpeg:', error.stderr || error.message)
    throw new Error('That file could not be converted.')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

const escapeXml = text => text.replace(/[<>&'"]/g, char => `&#${char.charCodeAt(0)};`)

/** Meme-style caption along the bottom, as a transparent 512x512 PNG. */
async function captionLayer(caption) {
  const text = caption.trim().slice(0, 80)
  const fontSize = text.length <= 14 ? 72 : text.length <= 36 ? 54 : 40
  const perLine = Math.floor((SIZE - 32) / (fontSize * 0.52))
  const lines = []
  for (const word of text.split(/\s+/)) {
    const last = lines.at(-1)
    if (last !== undefined && `${last} ${word}`.length <= perLine) lines[lines.length - 1] = `${last} ${word}`
    else lines.push(word)
  }
  const step = fontSize * 1.08
  const first = SIZE - 24 - (lines.length - 1) * step
  const rows = lines.map((line, index) => {
    const squeeze = line.length > perLine ? ` textLength="${SIZE - 32}" lengthAdjust="spacingAndGlyphs"` : ''
    return `<text x="256" y="${first + index * step}"${squeeze}>${escapeXml(line)}</text>`
  })
  return sharp(Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}">
      <g font-family="Impact, Arial Black, sans-serif" font-size="${fontSize}" text-anchor="middle"
         fill="#fff" stroke="#000" stroke-width="${fontSize / 7}" stroke-linejoin="round" paint-order="stroke">${rows.join('')}</g>
    </svg>`
  )).png().toBuffer()
}

async function encode(render, limit) {
  let output
  for (const quality of [85, 65, 45, 25, 10]) {
    output = await render(quality)
    if (output.length <= limit) break
  }
  return output
}

export async function imageToSticker(image, caption) {
  const square = await sharp(image).rotate()
    .resize(SIZE, SIZE, { fit: 'contain', background: CLEAR }).ensureAlpha().png().toBuffer()
  const layers = caption ? [{ input: await captionLayer(caption) }] : []
  return encode(quality => sharp(square).composite(layers).webp({ quality }).toBuffer(), MAX_STATIC)
}

export async function videoToSticker(video, caption) {
  const attempts = [[6, 15, 60], [6, 12, 40], [5, 10, 25], [4, 8, 12], [3, 8, 5]]
  let output
  for (const [seconds, fps, quality] of attempts) {
    output = await ffmpeg(video, [
      '-t', String(seconds), '-an',
      '-vf', `fps=${fps},scale=${SIZE}:${SIZE}:force_original_aspect_ratio=decrease,format=rgba,pad=${SIZE}:${SIZE}:-1:-1:color=0x00000000`,
      '-c:v', 'libwebp_anim', '-loop', '0', '-q:v', String(quality)
    ], 'webp')
    if (caption) output = await captionAnimated(output, caption, quality)
    if (output.length <= MAX_ANIMATED) break
  }
  return output
}

async function captionAnimated(webp, caption, quality) {
  const input = await captionLayer(caption)
  return sharp(webp, { animated: true })
    .composite([{ input, tile: true, gravity: 'northwest' }]).webp({ quality }).toBuffer()
}

/** An existing sticker is kept byte for byte unless a caption is added. */
export async function stickerToSticker(webp, caption) {
  if (!caption) return webp
  if (!isAnimatedWebp(webp)) return imageToSticker(webp, caption)
  const { width, pageHeight } = await sharp(webp, { animated: true }).metadata()
  if (width !== SIZE || pageHeight !== SIZE) {
    webp = await sharp(webp, { animated: true }).resize(SIZE, SIZE, { fit: 'contain', background: CLEAR }).webp().toBuffer()
  }
  return encode(quality => captionAnimated(webp, caption, quality), MAX_ANIMATED)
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
