import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { drawWord, openFont, shape } from './caption.js'
import { createEmoji, graphemes, isEmoji } from './emoji.js'

const COLOURS = ['#ff8a80', '#ffb74d', '#ffd54f', '#81d684', '#4dd0c4', '#64b5f6', '#a99bff', '#f48fc6']
const BLUE = '#53bdeb', WHITE = '#e9edef', GREY = '#8696a0'
const SPACE = 0.25, EMOJI = 1.22, LINE = 1.36
const MAX_TEXT = 2000

let fonts
/** Roboto is what WhatsApp uses on Android. Noto brings Hindi. */
const loadFonts = () => (fonts ??= {
  normal: [openFont('Roboto.ttf', 400), openFont('NotoSansDevanagari.ttf', 400)],
  bold: [openFont('Roboto.ttf', 700), openFont('NotoSansDevanagari.ttf', 700)]
})
const visible = text => text.replace(/[\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff\u00ad]/g, '')

/** Whether there is anything to show. */
export const isQuotable = text => Boolean(visible(text).trim())

/** A piece of text as shapes, in the first font that has all of it. Letters no font has stop everything: leaving them out would misquote someone. */
function letter(text, weight) {
  for (const font of loadFonts()[weight]) { const word = shape(text, font); if (word) return [word] }
  const parts = graphemes(text)
  if (parts.length < 2) throw Object.assign(new Error('There is no font for that'), { letters: true })
  return parts.flatMap(part => letter(part, weight))
}
/** A word as pieces of shapes and emojis, with widths in font sizes. */
function pieces(word, weight, colour) {
  const out = []
  let run = ''
  const flush = () => { if (run) out.push(...letter(run, weight).map(shapes => ({ shapes, width: shapes.width, colour }))); run = '' }
  for (const each of graphemes(word)) {
    if (isEmoji(each)) { flush(); out.push({ emoji: each, width: EMOJI }) } else run += each
  }
  flush()
  return out
}
const widthOf = list => list.reduce((sum, { width }) => sum + width, 0)

/** Lays a text out like a chat does: its own line breaks stay, *bold* is bold, tags are blue, and long words break. */
function layOut(text, limit) {
  const lines = []
  for (const paragraph of visible(text).replace(/\r\n?|[\u2028\u2029]/g, '\n').replace(/\t/g, ' ').split('\n')) {
    let line = [], used = 0
    const next = () => { lines.push({ parts: line, width: used }); line = []; used = 0 }
    const parts = paragraph.split(/((?<![^\s])\*[^\s*](?:[^*]*[^\s*])?\*(?![\p{L}\p{N}]))/u)
    const words = parts.flatMap((part, index) => (index % 2 ? part.slice(1, -1) : part).split(' ').map((word, at) => ({ word, weight: index % 2 ? 'bold' : 'normal', gap: at > 0 })))
    for (const { word, weight, gap } of words) {
      let list = pieces(word, weight, /^@\S/.test(word) ? BLUE : undefined)
      const space = gap ? SPACE : 0
      if (used && used + space + widthOf(list) > limit) next()
      else if (gap) { line.push({ width: SPACE }); used += SPACE }
      if (widthOf(list) > limit) list = graphemes(word).flatMap(each => pieces(each, weight, undefined))
      for (const piece of list) {
        if (used && used + piece.width > limit) next()
        line.push(piece)
        used += piece.width
      }
    }
    next()
  }
  return lines
}
const draw = (list, x, y, size, colour, emojis) => {
  let at = x
  return list.map(({ shapes, emoji, width, colour: own }) => {
    const from = at
    at += width * size
    if (shapes) return drawWord(shapes, from, y, size).map(({ d, transform }) => `<path d="${d}" transform="${transform}" fill="${own ?? colour}"/>`).join('')
    return emoji ? `<g transform="translate(${(from + size * 0.05).toFixed(1)} ${(y - size * 0.92).toFixed(1)}) scale(${(size * 1.12 / 36).toFixed(4)})">${emojis.get(emoji)}</g>` : ''
  }).join('')
}
/** One line that ends in dots when it's too long. */
function oneLine(text, weight, limit) {
  const whole = graphemes(visible(text).replace(/\s+/g, ' ').trim())
  for (let count = whole.length; count > 0; count--) {
    const list = `${whole.slice(0, count).join('')}${count < whole.length ? '...' : ''}`.split(' ').flatMap((word, at) => [...at ? [{ width: SPACE }] : [], ...pieces(word, weight)])
    if (widthOf(list) <= limit) return list
  }
  return []
}

const load = createEmoji()
/**
 * A message the way it stood in the chat: sender, picture, the exact text with its emojis, and the time.
 * It's drawn from what was written, so `note` says below it where the text comes from. As a sticker, only the bubble is left.
 */
export async function quotePicture({ name, text, photo, time = '', note = '', sticker = false, getEmoji = load }) {
  const long = graphemes(text), said = long.length > MAX_TEXT ? `${long.slice(0, MAX_TEXT).join('')}...` : text
  const only = graphemes(visible(said).replace(/\s/g, '')), big = only.length <= 3 && only.every(isEmoji)
  const face = sticker ? 80 : 92, side = sticker ? 0 : 40, pad = sticker ? 22 : 30, width = sticker ? 512 : 1080
  const left = side + face + (sticker ? 12 : 20), room = width - left - side - pad * 2
  const nameSize = sticker ? 32 : 36, timeSize = sticker || !time ? 0 : 26, noteSize = 25
  let size = sticker ? 54 : 42, lines = layOut(said, room / size)
  if (big) { size *= 2.2; lines = layOut(said, room / size) }
  const tall = () => pad * 1.4 + nameSize * 1.35 + lines.length * size * LINE + (timeSize ? timeSize * 1.5 : 0)
  while (sticker && size > 15 && tall() > 508) { size -= 1; lines = layOut(said, room / size) }

  // What doesn't fit ends in dots, so nobody takes a part for the whole message.
  const most = sticker ? Math.max(1, Math.floor((508 - (tall() - lines.length * size * LINE)) / (size * LINE))) : 120
  if (lines.length > most) lines = [...lines.slice(0, most - 1), { parts: pieces('...', 'normal'), width: widthOf(pieces('...', 'normal')) }]
  let who
  try { who = oneLine(name, 'bold', room / nameSize) } catch { who = [] }
  if (!who.length) who = oneLine('someone', 'bold', room / nameSize)
  const when = time ? oneLine(time, 'normal', 99) : [], below = note && !sticker ? oneLine(note, 'normal', (width - left - side) / noteSize) : []
  const emojis = await getEmoji([...lines.flatMap(({ parts }) => parts), ...who].flatMap(({ emoji }) => emoji ?? []))

  const height = tall(), bubble = Math.max(widthOf(who) * nameSize, widthOf(when) * timeSize, ...lines.map(line => line.width * size)) + pad * 2
  const top = sticker ? Math.max(2, (512 - height) / 2) : 44, whole = sticker ? 512 : Math.round(top + height + (below.length ? 92 : 44))
  const colour = COLOURS[createHash('sha256').update(name).digest()[0] % COLOURS.length], first = top + pad * 0.7 + nameSize * 1.35
  let initial = []
  if (!photo) try { initial = oneLine(graphemes(visible(name).trim())[0]?.toUpperCase() ?? '?', 'bold', 9) } catch { /* A letter no font has: the circle stays empty. */ }
  if (initial.some(({ emoji }) => emoji)) initial = []
  const picture = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${whole}">${sticker ? '' : `<rect width="${width}" height="${whole}" fill="#0b141a"/>`}
<path d="M${left - 14} ${top}H${left + 24}V${top + 26}z" fill="#202c33"/><rect x="${left}" y="${top}" width="${bubble}" height="${height}" rx="22" fill="#202c33"/><rect x="${left}" y="${top}" width="24" height="24" fill="#202c33"/>
<circle cx="${side + face / 2}" cy="${top + face / 2}" r="${face / 2}" fill="${colour}"/>${draw(initial, side + face / 2 - widthOf(initial) * face * 0.25, top + face * 0.67, face * 0.5, '#111b21', emojis)}
${draw(who, left + pad, top + pad * 0.7 + nameSize * 0.85, nameSize, colour, emojis)}
${lines.map(({ parts }, row) => draw(parts, left + pad, first + row * size * LINE + size * 0.98, size, WHITE, emojis)).join('')}
${draw(when, left + bubble - pad * 0.7 - widthOf(when) * timeSize, top + height - pad * 0.55, timeSize, GREY, emojis)}${draw(below, left, top + height + 50, noteSize, GREY, emojis)}</svg>`

  const layers = []
  if (photo) {
    const round = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${face}" height="${face}"><circle cx="${face / 2}" cy="${face / 2}" r="${face / 2}"/></svg>`)
    layers.push({ input: await sharp(photo).resize(face, face, { fit: 'cover' }).ensureAlpha().composite([{ input: round, blend: 'dest-in' }]).png().toBuffer(), left: side, top: Math.round(top) })
  }
  return sharp(Buffer.from(picture)).composite(layers).png().toBuffer()
}
