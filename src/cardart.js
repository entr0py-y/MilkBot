import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { STATS, statsAt, TIERS } from './cards.js'
import { DATA_DIR } from './config.js'
import { fitName, initialOf, loadFonts, paths, shapeAll, widthOf } from './lettering.js'

const W = 640, H = 940, EDGE = 18, FACE_W = W - EDGE * 2, FACE_H = 600
const HOSTS = ['cdn.jsdelivr.net', 'static.wikia.nocookie.net']
/** `light` is for the words and stars, `frame` for the border. */
const LOOKS = {
  1: { light: '#aab4bc', frame: ['#aab4bc', '#5d6972'] },
  2: { light: '#8fe0a4', frame: ['#8fe0a4', '#23794a'] },
  3: { light: '#86c8ff', frame: ['#86c8ff', '#1553a8'] },
  4: { light: '#d29bff', frame: ['#d29bff', '#5b1fa8'] },
  5: { light: '#ffd95e', frame: ['#ffe58a', '#f2b632', '#a86a00'] },
  6: { light: '#ff8fdc', frame: ['#ff6ec7', '#ffd86b', '#7dffb0', '#58d6ff', '#a78bff'] }
}
const STAR = 'M0 -10 2.9 -3.4 10 -3.1 4.6 1.5 6.2 8.6 0 4.8 -6.2 8.6 -4.6 1.5 -10 -3.1 -2.9 -3.4z'
const svg = body => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${body}</svg>`)

/** Hero pictures, fetched once and kept small on this device. Null when one can't be had. */
export function createPortraits({ dir = path.join(DATA_DIR, 'heroes'), get = fetch } = {}) {
  return async function portrait({ n, picture }) {
    const file = path.join(dir, `${n}.jpg`)
    if (existsSync(file)) return readFileSync(file)
    try {
      if (!HOSTS.includes(new URL(picture).hostname)) return null
      const response = await get(picture, { signal: AbortSignal.timeout(12_000) })
      if (!response.ok) throw new Error(`answered ${response.status}`)
      const data = Buffer.from(await response.arrayBuffer())
      if (data.length > 12_000_000) throw new Error('is too big')
      // Tall pictures are usually a whole body, so the top is where the face is.
      const small = await sharp(data).resize(FACE_W, FACE_H, { fit: 'cover', position: 'top' }).flatten({ background: '#26313a' }).jpeg({ quality: 82 }).toBuffer()
      mkdirSync(dir, { recursive: true })
      writeFileSync(file, small)
      return small
    } catch (error) {
      console.error('Could not get a hero picture:', error.message)
      return null
    }
  }
}

/** A hero as a card: the picture as it is, their name, stars and numbers, and a border that tells how rare they are. */
export async function heroPicture(hero, face, level = 1, { nameless = false } = {}) {
  const { light, frame } = LOOKS[hero.stars], { bold, normal } = loadFonts(), panel = '#151c22', seam = EDGE + FACE_H
  const centred = (words, y, size, colour) => paths(words, W / 2 - widthOf(words, size) / 2, y, size, colour)
  const label = (text, x, end) => {
    const words = shapeAll(text, bold), width = widthOf(words, 24) + 32, left = end ? x - width : x
    return `<rect x="${left}" y="34" width="${width}" height="40" rx="20" fill="#0c1115" opacity="0.88"/>${paths(words, left + 16, 62, 24, light)}`
  }
  const back = svg(`<defs><linearGradient id="frame" x1="0" y1="0" x2="1" y2="1">${frame.map((colour, index) => `<stop offset="${index / (frame.length - 1)}" stop-color="${colour}"/>`).join('')}</linearGradient></defs>
<rect width="${W}" height="${H}" fill="url(#frame)"/><rect x="${EDGE}" y="${EDGE}" width="${FACE_W}" height="${H - EDGE * 2}" fill="${panel}"/>${face ? '' : centred(nameless ? shapeAll('?', bold) : initialOf(hero.name), 420, 300, light)}`)

  const stars = Array.from({ length: hero.stars }, (_, index) => `<path d="${STAR}" transform="translate(${W / 2 + (index - (hero.stars - 1) / 2) * 46} ${seam + 84}) scale(1.85)" fill="${light}"/>`).join('')
  const numbers = statsAt(hero, level).map((value, index) => {
    const x = 44 + (index % 3) * 194, y = seam + 150 + Math.floor(index / 3) * 72, words = shapeAll(String(value), bold)
    return `${paths(shapeAll(STATS[index], normal), x, y, 22, '#9fb0bc')}${paths(words, x + 164 - widthOf(words, 28), y, 28, '#fff')}
<rect x="${x}" y="${y + 12}" width="164" height="8" rx="4" fill="#0a0e11"/><rect x="${x}" y="${y + 12}" width="${Math.max(8, Math.min(164, 1.64 * value)).toFixed(1)}" height="8" rx="4" fill="${light}"/>`
  }).join('')
  // The picture only gets darker at the very bottom, where the name begins.
  const front = svg(`<defs><linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${panel}" stop-opacity="0"/><stop offset="0.9" stop-color="${panel}"/></linearGradient></defs>
<rect x="${EDGE}" y="${seam - 130}" width="${FACE_W}" height="131" fill="url(#fade)"/>${label(hero.verse, 40)}${label(level > 1 ? `LEVEL ${level}` : TIERS[hero.stars].name.toUpperCase(), W - 40, true)}
${centred(nameless ? shapeAll('? ? ?', bold) : fitName(hero.name, 60, FACE_W - 60), seam + 36, 60, '#fff')}${stars}${numbers}`)

  return sharp(back).composite([...face ? [{ input: face, left: EDGE, top: EDGE }] : [], { input: front }]).jpeg({ quality: 90 }).toBuffer()
}
