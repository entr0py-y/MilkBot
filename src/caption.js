import { readFileSync } from 'node:fs'
import path from 'node:path'
import * as hb from 'harfbuzzjs'

const WIDTH = 480
const MAX_LINES = 3
const LINE = 1.12

export function openFont(file, weight) {
  const face = new hb.Face(new hb.Blob(new Uint8Array(readFileSync(path.resolve(import.meta.dirname, '../fonts', file))).buffer))
  const font = new hb.Font(face)
  if (weight) font.setVariations([new hb.Variation('wght', weight)])
  return { font, upem: face.upem, paths: new Map() }
}

let fonts
/** Anton looks like classic meme text but only knows Latin. Baloo 2 also covers Hindi. */
const loadFonts = () => (fonts ??= [openFont('Anton.ttf'), openFont('Baloo2.ttf', 800)])

/** Turns text into glyph outlines, one unit being one font size. Null when the font lacks a letter. */
export function shape(text, { font, upem, paths }) {
  const buffer = new hb.Buffer()
  buffer.addText(text)
  buffer.guessSegmentProperties()
  hb.shape(font, buffer)
  const infos = buffer.getGlyphInfos(), positions = buffer.getGlyphPositions()
  const glyphs = []
  let x = 0
  for (const [index, { codepoint }] of infos.entries()) {
    if (codepoint === 0) return null
    if (!paths.has(codepoint)) paths.set(codepoint, font.glyphToPath(codepoint))
    const { xAdvance, xOffset, yOffset } = positions[index]
    glyphs.push({ d: paths.get(codepoint), x: x + xOffset / upem, y: yOffset / upem, scale: 1 / upem })
    x += xAdvance / upem
  }
  return { glyphs, width: x }
}

export function wrap(words, size, gap, limit = WIDTH) {
  const lines = [[]]
  let used = 0
  for (const word of words) {
    const width = word.width * size
    if (used && used + gap * size + width > limit) { lines.push([]); used = 0 }
    used += (used ? gap * size : 0) + width
    lines.at(-1).push(word)
  }
  return lines
}

/** One word's glyphs as paths, with its baseline starting at x, y. */
export const drawWord = ({ glyphs }, x, y, size) => glyphs.map(glyph => {
  const scale = size * glyph.scale
  return { d: glyph.d, scale, transform: `translate(${(x + glyph.x * size).toFixed(2)} ${(y - glyph.y * size).toFixed(2)}) scale(${scale.toFixed(6)} ${(-scale).toFixed(6)})` }
})

/**
 * Meme-style caption for the bottom of a 512x512 picture, as an SVG of plain shapes.
 * No text is left for the image library to draw, because on Android it has no fonts.
 */
export function captionSvg(caption) {
  const words = caption.trim().slice(0, 80).split(/\s+/)
    .map(word => loadFonts().map(font => shape(word, font)).find(Boolean)).filter(Boolean)
  if (!words.length) throw new Error('That text cannot be written on a sticker.')
  const gap = 0.24
  const widest = Math.max(...words.map(({ width }) => width))
  let size = Math.min(92, WIDTH / widest)
  while (size > 26 && wrap(words, size, gap).length > (size > 60 ? 2 : MAX_LINES)) size -= 2
  const lines = wrap(words, size, gap)

  const shapes = []
  for (const [row, line] of lines.entries()) {
    const y = 512 - size * 0.32 - (lines.length - 1 - row) * size * LINE
    let x = (512 - line.reduce((sum, { width }) => sum + width * size, (line.length - 1) * gap * size)) / 2
    for (const word of line) {
      for (const { d, scale, transform } of drawWord(word, x, y, size)) shapes.push({ d, stroke: size / 6 / scale, transform })
      x += (word.width + gap) * size
    }
  }
  // Every outline goes down first, so no letter's outline covers the letter before it.
  const outline = shapes.map(({ d, stroke, transform }) => `<path d="${d}" transform="${transform}" stroke-width="${stroke.toFixed(1)}"/>`).join('')
  const fill = shapes.map(({ d, transform }) => `<path d="${d}" transform="${transform}"/>`).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><g fill="#000" stroke="#000" stroke-linejoin="round">${outline}</g><g fill="#fff">${fill}</g></svg>`
}
