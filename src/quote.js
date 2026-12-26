import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { wrap } from './caption.js'
import { fitName, GAP, initialOf, loadFonts, paths, plain, shapeAll, widthOf } from './lettering.js'

const SIZE = 512
const FACE = 84
const LEFT = FACE + 14
const PAD = 26
const INNER = SIZE - LEFT - PAD * 2
const MAX_TEXT = 280
const LINE = 1.22
const COLOURS = ['#ff8a80', '#ffb74d', '#ffd54f', '#81d684', '#4dd0c4', '#64b5f6', '#a99bff', '#f48fc6']

/** Whether there is anything left to write once the emojis are gone. */
export const isQuotable = text => Boolean(plain(text))

/** Draws a message as a chat bubble with the sender's name and picture, 512x512. */
export async function quotePicture({ name, text, photo }) {
  const { normal } = loadFonts()
  const clean = plain(text)
  const words = shapeAll([...clean].length > MAX_TEXT ? `${[...clean].slice(0, MAX_TEXT).join('').trim()}...` : clean, normal)
  if (!clean || !words) throw new Error('That has letters which cannot be written on a sticker.')

  const nameSize = 34
  const nameWords = fitName(name, nameSize, INNER)
  const nameLine = nameSize * 1.3
  const widest = Math.max(...words.map(({ width }) => width))
  let size = Math.min(58, INNER / widest)
  const heightAt = size => PAD * 1.6 + nameLine + wrap(words, size, GAP, INNER).length * size * LINE
  while (size > 18 && heightAt(size) > SIZE - 8) size -= 1
  const lines = wrap(words, size, GAP, INNER)

  const height = heightAt(size)
  const width = Math.max(widthOf(nameWords, nameSize), ...lines.map(line => widthOf(line, size))) + PAD * 2
  const top = (SIZE - height) / 2
  const colour = COLOURS[createHash('sha256').update(name).digest()[0] % COLOURS.length]
  const firstLine = top + PAD * 0.8 + nameLine
  const initial = initialOf(name)
  const middle = FACE / 2

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}">
<rect x="${LEFT}" y="${top}" width="${width}" height="${height}" rx="30" fill="#1f2a33"/>
<circle cx="${middle}" cy="${top + middle}" r="${middle}" fill="${colour}"/>
${photo ? '' : paths(initial, middle - widthOf(initial, 50) / 2, top + middle + 17, 50, '#1f2a33')}
${paths(nameWords, LEFT + PAD, top + PAD * 0.8 + nameSize * 0.85, nameSize, colour)}
${lines.map((line, row) => paths(line, LEFT + PAD, firstLine + row * size * LINE + size * 0.85, size, '#fff')).join('')}
</svg>`

  const layers = []
  if (photo) {
    const circle = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${FACE}" height="${FACE}"><circle cx="${middle}" cy="${middle}" r="${middle}"/></svg>`)
    const face = await sharp(photo).resize(FACE, FACE, { fit: 'cover' }).ensureAlpha().composite([{ input: circle, blend: 'dest-in' }]).png().toBuffer()
    layers.push({ input: face, left: 0, top: Math.round(top) })
  }
  return sharp(Buffer.from(svg)).composite(layers).png().toBuffer()
}
