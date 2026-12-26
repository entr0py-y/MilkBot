import { drawWord, openFont, shape } from './caption.js'

export const GAP = 0.26

let fonts
export const loadFonts = () => (fonts ??= { bold: openFont('Baloo2.ttf', 800), normal: openFont('Baloo2.ttf', 550) })

/** Emojis and invisible characters have no shape in the fonts. */
export const plain = text => text.replace(/[\p{Cf}️⃣]/gu, '').replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}]/gu, ' ').replace(/\s+/g, ' ').trim()

/** Every word as shapes. A letter the font lacks stops the whole thing, because leaving words out would misquote someone. */
export function shapeAll(text, font) {
  // A long link or a "hahahaha" has to break somewhere.
  const words = text.split(' ').flatMap(word => [...word].length > 20 ? word.match(/.{1,18}/gsu) : [word]).map(word => shape(word, font))
  return words.includes(null) ? null : words
}

/** Words on one line as SVG paths, with the baseline starting at x, y. */
export const paths = (words, x, y, size, colour) => {
  let at = x
  return words.map(word => {
    const drawn = drawWord(word, at, y, size)
    at += (word.width + GAP) * size
    return drawn.map(({ d, transform }) => `<path d="${d}" transform="${transform}" fill="${colour}"/>`).join('')
  }).join('')
}
export const widthOf = (words, size) => words.reduce((sum, { width }) => sum + width * size, (words.length - 1) * GAP * size)

/** A name on one line, cut short if it has to be. One in letters the font lacks becomes "someone". */
export function fitName(name, size, limit) {
  for (let text = plain(name); text; text = [...text].slice(0, -1).join('').trim()) {
    const words = shapeAll(text, loadFonts().bold)
    if (words && widthOf(words, size) <= limit) return words
  }
  return shapeAll('someone', loadFonts().bold)
}

/** The first letter of a name, for people without a picture. */
export const initialOf = name => shapeAll([...plain(name)][0]?.toUpperCase() ?? '?', loadFonts().bold) ?? shapeAll('?', loadFonts().bold)
