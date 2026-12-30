import sharp from 'sharp'
import { videoToSticker } from './media.js'

const SIZE = 512
const MAX_STILL = 100_000, MAX_MOVING = 500_000
/** More than this would need too much memory on a phone. Normal stickers have less than half. */
const MAX_FRAMES = 200
/** As big as a photo gets on WhatsApp anyway. */
const MAX_SIDE = 2048
const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 }
/** 💔 the way WhatsApp shows it on Android: glossy, with a thick crack. Drawn here, 640 by 640, so it's sharp at every size and needs no internet. */
const LEFT = 'M225 88C205 80 186 76 165 76C75 76 8 150 8 250C8 372 132 494 324 609L216 354L325 262L284 160C270 126 250 100 225 88Z'
const RIGHT = 'M360 85C388 50 428 31 470 31C565 31 631 108 631 205C631 350 502 468 357 544L312 385L435 283Z'
const HEART_DEFS = `<defs>
<radialGradient id="red" gradientUnits="userSpaceOnUse" cx="320" cy="300" r="350"><stop offset="0" stop-color="#ff4d4d"/><stop offset="0.55" stop-color="#f83a3c"/><stop offset="1" stop-color="#c9161f"/></radialGradient>
<linearGradient id="shine" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.82"/><stop offset="1" stop-color="#fff" stop-opacity="0.1"/></linearGradient>
<filter id="rim" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="7"/></filter>
<clipPath id="left"><path d="${LEFT}"/></clipPath><clipPath id="right"><path d="${RIGHT}"/></clipPath>
<g id="heart">
<path d="M225 88C262 98 288 116 304 148L354 265L240 365L330 614L322 607L216 354L325 262Z" fill="#e00000"/><path d="M325 262L354 265L240 365L216 354Z" fill="#a60000"/>
<path d="${LEFT}" fill="url(#red)"/><g clip-path="url(#left)"><path d="${LEFT}" fill="none" stroke="#c4101a" stroke-width="30" filter="url(#rim)"/></g>
<path d="M165 96C100 96 48 146 42 216C42 230 50 232 64 228C130 204 200 204 270 220C284 222 286 214 282 200C264 134 226 96 165 96Z" fill="url(#shine)"/>
<path d="M360 85L336 106L405 275L435 283Z" fill="#a60000"/><path d="M405 275L435 283L312 385L291 378Z" fill="#e00000"/><path d="M291 378L312 385L357 544L352 547Z" fill="#a60000"/>
<path d="${RIGHT}" fill="url(#red)"/><g clip-path="url(#right)"><path d="${RIGHT}" fill="none" stroke="#c4101a" stroke-width="30" filter="url(#rim)"/></g>
<path d="M470 51C432 51 398 66 374 96L398 164C462 150 520 164 576 186C592 190 600 184 600 168C594 98 540 51 470 51Z" fill="url(#shine)"/>
</g></defs>`

/** How many hearts go on a sticker, and on a photo, which has more room. */
const ON_STICKER = 2, ON_PHOTO = 3

/** What went wrong, for whoever asked: 'odd' (not a normal sticker), 'still' (nothing to reverse) or 'long'. */
export class EffectError extends Error { constructor(why) { super(`Effect: ${why}`); this.why = why } }

/** Where the first frame has something on it. Cut-out stickers can be much smaller than their square. */
async function edgesOf(webp) {
  const { data, info: { width, height } } = await sharp(webp).resize(128, 128, { fit: 'contain', background: CLEAR }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  let left = width, top = height, right = -1, bottom = -1
  for (let at = 0; at < width * height; at++) if (data[at * 4 + 3] > 40) {
    const x = at % width, y = Math.floor(at / width)
    left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y)
  }
  const scale = SIZE / width
  return right < 0 ? { left: 0, top: 0, right: SIZE, bottom: SIZE } : { left: left * scale, top: top * scale, right: (right + 1) * scale, bottom: (bottom + 1) * scale }
}

/** `count` times 💔 in one line on an empty sheet. `middle` is the middle of the line, and `y` its upper edge. */
const sheet = ({ width, height, middle, y, size, count }) => {
  const step = size * 1.24, line = Array.from({ length: count }, (_, at) => `<use href="#heart" transform="translate(${middle - size / 2 + (at - (count - 1) / 2) * step} ${y}) scale(${size / 640})"/>`)
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${HEART_DEFS}${line.join('')}</svg>`)).png().toBuffer()
}

/** The hearts for a sticker, low in the middle of whatever is on it. */
async function hearts(webp) {
  const { left, top, right, bottom } = await edgesOf(webp), size = Math.min(104, Math.max(72, Math.min(right - left, bottom - top) * 0.22)), half = size * 1.24 * (ON_STICKER - 1) / 2 + size / 2 + 8
  return sheet({ width: SIZE, height: SIZE, middle: Math.min(SIZE - half, Math.max(half, (left + right) / 2)), y: Math.min(SIZE - size, bottom - size * 0.35) - size, size, count: ON_STICKER })
}

/** Every frame as plain pixels under each other, 512 by 512, with 4 numbers for each. */
async function pixelsOf(webp) {
  const { data, info: { height } } = await sharp(webp, { animated: true }).resize(SIZE, SIZE, { fit: 'contain', background: CLEAR }).toColourspace('srgb').ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return { data, open: pixels => sharp(pixels, { raw: { width: SIZE, height, channels: 4, pageHeight: SIZE } }) }
}

/** Whole frames from last to first. */
function backwards(data) {
  const length = SIZE * SIZE * 4, frames = data.length / length, turned = Buffer.allocUnsafe(data.length)
  for (let at = 0; at < frames; at++) data.copy(turned, (frames - 1 - at) * length, at * length, (at + 1) * length)
  return turned
}

/** How hard the black and white is. Photos are mostly greys in the middle, so they need more than stickers to look just as strong. */
const STICKER_LOOK = { cut: 0.02, dark: 70, light: 195, bends: 1 }, PHOTO_LOOK = { cut: 0.06, dark: 100, light: 165, bends: 2 }

/**
 * Black and white with a lot of contrast: the darkest part becomes black, the brightest white, and what's between moves away from grey.
 * `cut` is how much of the picture counts as darkest and brightest, and every one of the `bends` pushes the greys further apart.
 */
function noir(data, { cut, dark, light, bends }) {
  const counts = new Uint32Array(256), brightness = at => (data[at] * 299 + data[at + 1] * 587 + data[at + 2] * 114) / 1000 | 0
  let seen = 0
  for (let at = 0; at < data.length; at += 4) if (data[at + 3] > 40) { counts[brightness(at)]++; seen++ }
  const reach = part => { let sum = 0; return Math.max(0, counts.findIndex(count => (sum += count) > seen * part)) }
  // Never so far that a light colour turns white, or a dark one black, just because nothing on it is lighter or darker.
  const low = Math.min(dark, reach(cut)), high = Math.max(light, reach(1 - cut))
  const curve = Uint8Array.from({ length: 256 }, (_, value) => { const t = Math.min(1, Math.max(0, (value - low) / (high - low))), bent = Array(bends).fill().reduce(x => x * x * (3 - 2 * x), t); return Math.round((bent * 0.8 + t * 0.2) * 255) })
  for (let at = 0; at < data.length; at += 4) data[at] = data[at + 1] = data[at + 2] = curve[brightness(at)]
  return data
}

/** Small enough for WhatsApp, as good as that allows. */
async function encode(picture, options, limit) {
  let output
  for (const quality of [80, 60, 40, 20, 8]) {
    output = await picture().webp({ quality, ...options }).toBuffer()
    if (output.length <= limit) break
  }
  return output
}

/**
 * Changes a sticker, GIF or video, and returns a sticker that moves when it did. `effect` is 'invert' for the opposite colours,
 * 'reverse' to play it backwards, or 'dead' for hard black and white with 💔 💔 on it.
 */
export async function withEffect(effect, kind, data) {
  const webp = kind === 'video' ? await videoToSticker(data) : data
  // Some of WhatsApp's own ones that move are something else entirely.
  if (webp.toString('latin1', 8, 12) !== 'WEBP') throw new EffectError('odd')
  const { pages = 1, delay = [], loop = 0 } = await sharp(webp).metadata().catch(() => { throw new EffectError('odd') }), isMoving = pages > 1
  if (pages > MAX_FRAMES) throw new EffectError('long')
  if (effect === 'reverse' && !isMoving) throw new EffectError('still')
  const times = Array.from({ length: pages }, (_, at) => delay[at] ?? 100), options = isMoving ? { delay: times, loop } : {}, limit = isMoving ? MAX_MOVING : MAX_STILL
  const { data: pixels, open } = await pixelsOf(webp)
  if (effect === 'reverse') { const turned = backwards(pixels); return encode(() => open(turned), { ...options, delay: times.reverse() }, limit) }
  if (effect === 'invert') return encode(() => open(pixels).negate({ alpha: false }), options, limit)
  const input = await hearts(webp), grey = noir(pixels, STICKER_LOOK)
  return encode(() => open(grey).composite([{ input, tile: true, gravity: 'northwest' }]), options, limit)
}

/** The same for a photo, which stays a photo in its own shape. There is nothing to reverse in one. */
export async function photoWithEffect(effect, photo) {
  if (effect === 'reverse') throw new EffectError('still')
  const { data, info: { width, height } } = await sharp(photo).rotate().resize(MAX_SIDE, MAX_SIDE, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#fff' }).toColourspace('srgb').ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const open = pixels => sharp(pixels, { raw: { width, height, channels: 4 } }), finish = picture => picture.removeAlpha().jpeg({ quality: 90 }).toBuffer()
  if (effect === 'invert') return finish(open(data).negate({ alpha: false }))
  const size = Math.min(width, height) * 0.17
  return finish(open(noir(data, PHOTO_LOOK)).composite([{ input: await sheet({ width, height, middle: width / 2, y: height - size * 2.3, size, count: ON_PHOTO }) }]))
}
