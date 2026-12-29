import sharp from 'sharp'
import { labelSticker } from './label.js'

const SIZE = 512
/** A thick arrow pointing up, on a 512 square. Down is the same arrow turned around. */
const ARROW = 'M256 70 L436 262 L326 262 L326 440 L186 440 L186 262 L76 262 Z'

/** The arrow sticker as an SVG: plain beige, with a soft edge so it shows on light chats too. Drawn here, nothing generated. */
export function arrowSvg(side) {
  const turn = side === 'up' ? '' : `rotate(180 ${SIZE / 2} ${SIZE / 2})`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}">
  <g transform="translate(0 10)"><path d="${ARROW}" transform="${turn}" fill="#000" opacity="0.18" stroke="#000" stroke-width="28" stroke-linejoin="round"/></g>
  <path d="${ARROW}" transform="${turn}" fill="#e6d5b8" stroke="#e6d5b8" stroke-width="28" stroke-linejoin="round"/>
</svg>`
}

const drawn = new Map()
/** Where it went, as a sticker. Each arrow is only drawn once. */
export function arrowSticker(side) {
  if (!drawn.has(side)) {
    const sticker = sharp(Buffer.from(arrowSvg(side))).webp({ quality: 90 }).toBuffer().then(webp => labelSticker(webp))
    drawn.set(side, sticker)
    sticker.catch(() => drawn.delete(side))
  }
  return drawn.get(side)
}
