import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { drawWord, openFont, shape, wrap } from './caption.js'

const SIZE = 512
const FACE = 84
const LEFT = FACE + 14
const PAD = 26
const INNER = SIZE - LEFT - PAD * 2
const MAX_TEXT = 280
const LINE = 1.22
const GAP = 0.26
const COLOURS = ['#ff8a80', '#ffb74d', '#ffd54f', '#81d684', '#4dd0c4', '#64b5f6', '#a99bff', '#f48fc6']

let fonts
const loadFonts = () => (fonts ??= { bold: openFont('Baloo2.ttf', 800), normal: openFont('Baloo2.ttf', 550) })

/** Emojis and invisible characters have no shape in the fonts. */
const plain = text => text.replace(/[\p{Cf}\ufe0f\u20e3]/gu, '').replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}]/gu, ' ').replace(/\s+/g, ' ').trim()

/** Every word as shapes. A letter the font lacks stops the whole thing, because leaving words out would misquote someone. */
function shapeAll(text, font) {
  // A long link or a "hahahaha" has to break somewhere.
  const words = text.split(' ').flatMap(word => [...word].length > 20 ? word.match(/.{1,18}/gsu) : [word]).map(word => shape(word, font))
  return words.includes(null) ? null : words
}

const paths = (words, x, y, size, colour) => {
  let at = x
  return words.map(word => {
    const drawn = drawWord(word, at, y, size)
    at += (word.width + GAP) * size
    return drawn.map(({ d, transform }) => `<path d="${d}" transform="${transform}" fill="${colour}"/>`).join('')
  }).join('')
}
const widthOf = (words, size) => words.reduce((sum, { width }) => sum + width * size, (words.length - 1) * GAP * size)

/** The name on one line, cut short if it has to be. Names in letters the font lacks are left out. */
function fitName(name, size) {
  for (let text = plain(name); text; text = [...text].slice(0, -1).join('').trim()) {
    const words = shapeAll(text, loadFonts().bold)
    if (words && widthOf(words, size) <= INNER) return words
  }
  return shapeAll('someone', loadFonts().bold)
}

/** Whether there is anything left to write once the emojis are gone. */
export const isQuotable = text => Boolean(plain(text))

/** Draws a message as a chat bubble with the sender's name and picture, 512x512. */
export async function quotePicture({ name, text, photo }) {
  const { normal, bold } = loadFonts()
  const clean = plain(text)
  const words = shapeAll([...clean].length > MAX_TEXT ? `${[...clean].slice(0, MAX_TEXT).join('').trim()}...` : clean, normal)
  if (!clean || !words) throw new Error('That has letters which cannot be written on a sticker.')

  const nameSize = 34
  const nameWords = fitName(name, nameSize)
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
  const initial = shapeAll([...plain(name)][0]?.toUpperCase() ?? '?', bold) ?? shapeAll('?', bold)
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
