import sharp from 'sharp'
import { encode, MOVING, videoToPixels, videoToSticker } from './media.js'

const SIZE = 512
const MAX_STILL = 100_000, MAX_MOVING = 500_000
/** More than this would need too much memory on a phone. Normal stickers have less than half. */
const MAX_FRAMES = 200
/** As big as a photo gets on WhatsApp anyway. */
const MAX_SIDE = 2048
/** One frame of plain pixels. */
const FRAME = SIZE * SIZE * 4
/** How many frames a second a video keeps. */
const VIDEO_FPS = 12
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

/** Where a frame has something on it. Cut-out stickers can be much smaller than their square. */
function edgesOf(frame) {
  let left = SIZE, top = SIZE, right = -1, bottom = -1
  for (let y = 0; y < SIZE; y += 4) for (let x = 0; x < SIZE; x += 4) if (frame[(y * SIZE + x) * 4 + 3] > 40) {
    left = Math.min(left, x); right = Math.max(right, x + 4); top = Math.min(top, y); bottom = y + 4
  }
  return right < 0 ? { left: 0, top: 0, right: SIZE, bottom: SIZE } : { left, top, right, bottom }
}

/** `count` times 💔 in one line on an empty sheet. `middle` is the middle of the line, and `y` its upper edge. */
const sheet = ({ width, height, middle, y, size, count }) => {
  const step = size * 1.24, line = Array.from({ length: count }, (_, at) => `<use href="#heart" transform="translate(${middle - size / 2 + (at - (count - 1) / 2) * step} ${y}) scale(${size / 640})"/>`)
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${HEART_DEFS}${line.join('')}</svg>`)).png().toBuffer()
}

/** The hearts for a sticker, low in the middle of whatever is on its first frame. */
function hearts(frame) {
  const { left, top, right, bottom } = edgesOf(frame), size = Math.min(104, Math.max(72, Math.min(right - left, bottom - top) * 0.22)), half = size * 1.24 * (ON_STICKER - 1) / 2 + size / 2 + 8
  return sheet({ width: SIZE, height: SIZE, middle: Math.min(SIZE - half, Math.max(half, (left + right) / 2)), y: Math.min(SIZE - size, bottom - size * 0.35) - size, size, count: ON_STICKER })
}

/** Hard black and white with the hearts on every frame. They cover a small part, so they go on by hand and the rest isn't copied again. */
async function withHearts(data) {
  const over = await sharp(await hearts(data.subarray(0, FRAME))).ensureAlpha().raw().toBuffer(), spots = []
  for (let at = 0; at < FRAME; at += 4) if (over[at + 3]) spots.push(at)
  noir(data, STICKER_LOOK)
  for (let frame = 0; frame < data.length; frame += FRAME) for (const spot of spots) {
    const to = frame + spot, top = over[spot + 3] / 255, under = data[to + 3] / 255 * (1 - top), all = top + under
    for (let colour = 0; colour < 3; colour++) data[to + colour] = Math.round((over[spot + colour] * top + data[to + colour] * under) / all)
    data[to + 3] = Math.round(all * 255)
  }
  return data
}

/** Every frame as plain pixels under each other, 512 by 512, with 4 numbers for each. */
const pixelsOf = webp => sharp(webp, { animated: true }).resize(SIZE, SIZE, { fit: 'contain', background: CLEAR }).toColourspace('srgb').ensureAlpha().raw().toBuffer()

/** Four numbers at a time. Going over them one by one takes several times as long, and a sticker has millions. */
const fours = data => data.byteOffset % 4 ? null : new Uint32Array(data.buffer, data.byteOffset, data.length >> 2)

/** The opposite colours. What is see-through stays that way. */
function opposite(data) {
  const all = fours(data)
  if (all) for (let at = 0; at < all.length; at++) all[at] ^= 0x00ffffff
  else for (let at = 0; at < data.length; at++) if (at % 4 < 3) data[at] = 255 - data[at]
  return data
}

/** Whole frames from last to first. */
function backwards(data) {
  const frames = data.length / FRAME, turned = Buffer.allocUnsafe(data.length)
  for (let at = 0; at < frames; at++) data.copy(turned, (frames - 1 - at) * FRAME, at * FRAME, (at + 1) * FRAME)
  return turned
}

/** How hard the black and white is. Photos are mostly greys in the middle, so they need more than stickers to look just as strong. */
const STICKER_LOOK = { cut: 0.02, dark: 70, light: 195, bends: 1 }, PHOTO_LOOK = { cut: 0.06, dark: 100, light: 165, bends: 2 }

/**
 * Black and white with a lot of contrast: the darkest part becomes black, the brightest white, and what's between moves away from grey.
 * `cut` is how much of the picture counts as darkest and brightest, and every one of the `bends` pushes the greys further apart.
 */
function noir(data, { cut, dark, light, bends }) {
  const counts = new Uint32Array(256), brightness = at => (data[at] * 77 + data[at + 1] * 150 + data[at + 2] * 29) >> 8
  let seen = 0
  // Every third one is plenty to know how light and dark it is.
  for (let at = 0; at < data.length; at += 12) if (data[at + 3] > 40) { counts[brightness(at)]++; seen++ }
  const reach = part => { let sum = 0; return Math.max(0, counts.findIndex(count => (sum += count) > seen * part)) }
  // Never so far that a light colour turns white, or a dark one black, just because nothing on it is lighter or darker.
  const low = Math.min(dark, reach(cut)), high = Math.max(light, reach(1 - cut))
  const curve = Uint8Array.from({ length: 256 }, (_, value) => { const t = Math.min(1, Math.max(0, (value - low) / (high - low))), bent = Array(bends).fill().reduce(x => x * x * (3 - 2 * x), t); return Math.round((bent * 0.8 + t * 0.2) * 255) })
  for (let at = 0; at < data.length; at += 4) if (data[at + 3]) data[at] = data[at + 1] = data[at + 2] = curve[brightness(at)]
  return data
}

/**
 * Changes a sticker, GIF or video, and returns a sticker that moves when it did. `effect` is 'invert' for the opposite colours,
 * 'reverse' to play it backwards, or 'dead' for hard black and white with 💔 💔 on it.
 */
export async function withEffect(effect, kind, data) {
  if (kind === 'video') {
    const pixels = await videoToPixels(data, { fps: VIDEO_FPS }), pages = pixels.length / FRAME
    if (pages > 1) return changed(effect, pixels, { times: Array(pages).fill(Math.round(1000 / VIDEO_FPS)), loop: 0, first: 60, canThin: true })
    // Only one frame, so it's a still one.
    data = await videoToSticker(data)
  }
  // Some of WhatsApp's own ones that move are something else entirely.
  if (data.toString('latin1', 8, 12) !== 'WEBP') throw new EffectError('odd')
  const { pages = 1, delay = [], loop = 0 } = await sharp(data).metadata().catch(() => { throw new EffectError('odd') })
  if (pages > MAX_FRAMES) throw new EffectError('long')
  if (effect === 'reverse' && pages < 2) throw new EffectError('still')
  // A sticker that is already big was made small once, and won't look better than that again.
  return changed(effect, await pixelsOf(data), { times: Array.from({ length: pages }, (_, at) => delay[at] ?? 100), loop, first: pages > 1 && data.length > MAX_MOVING / 3 ? 60 : 80 })
}

/**
 * The effect on plain pixels, as a sticker. `times` is how long every frame stays, and `first` the quality to start with.
 * With `canThin`, one with too much going on loses every second frame, then what's after 4 seconds, and then more frames, before it gets ugly.
 */
async function changed(effect, pixels, { times, loop, first, canThin = false }) {
  const isMoving = times.length > 1
  let delay = effect === 'reverse' ? [...times].reverse() : times
  let done = effect === 'reverse' ? backwards(pixels) : effect === 'invert' ? opposite(pixels) : await withHearts(pixels)
  const sticker = (start, least) => encode(quality => sharp(done, { raw: { width: SIZE, height: SIZE * delay.length, channels: 4, pageHeight: SIZE } })
    .webp({ quality, ...(isMoving && { ...MOVING, delay, loop }) }).toBuffer(), isMoving ? MAX_MOVING : MAX_STILL, start, least)
  if (!canThin) return sticker(first)
  for (let round = 0, start = first; ; round++, start = 40) {
    const fitting = await sticker(start, delay.length > 3 ? 25 : 0)
    if (fitting) return fitting
    if (round === 1 && delay.length * 2 > 4 * VIDEO_FPS) { done = done.subarray(0, 2 * VIDEO_FPS * FRAME); delay = delay.slice(0, 2 * VIDEO_FPS); continue }
    const kept = Array.from({ length: Math.ceil(delay.length / 2) }, (_, at) => at * 2)
    done = Buffer.concat(kept.map(at => done.subarray(at * FRAME, (at + 1) * FRAME)))
    delay = kept.map(at => delay[at] + (delay[at + 1] ?? 0))
  }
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
