import path from 'node:path'
import sharp from 'sharp'
import { shape } from './caption.js'
import { createEmoji } from './emoji.js'
import { paths, plain, shapeAll, widthOf } from './lettering.js'
import { DEFS, EDGE, fitName, HEIGHT, inAnyFont, inOneLine, INK, loadFonts, polaroid, scraps, SOFT, strap, tape, WIDTH } from './profile.js'

/** As many as fit on the paper. The text under the picture has everyone. */
const ROWS = 6
const CHIPS = ['#ffe777', '#a9dcff', '#ff9cc4', '#fffdf8', '#fffdf8', '#fffdf8']
const drawEmoji = createEmoji()
const HEART = 'M12 21C5 15 1 11.500 1 7.200 1 3.800 3.600 1.500 6.600 1.500 8.800 1.500 10.800 2.700 12 4.700 13.200 2.700 15.200 1.500 17.400 1.500 20.400 1.500 23 3.800 23 7.200 23 11.500 19 15 12 21z'

/** A name in the letters the fonts know, without the ones that are only there to look fancy. */
const written = name => plain(String(name ?? '').normalize('NFKC')) || 'someone'
const picture = body => sharp(path.join(import.meta.dirname, 'cloth-pink.webp'))
  .composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${WIDTH}" height="${HEIGHT}">${DEFS}${body}</svg>`) }])
  .jpeg({ quality: 86 }).toBuffer()

/**
 * A ranking in the look of /profile: whoever is first in a taped photo, the title cut out of paper, and the list.
 * `rows` are { name, value, note }, best first, and `avatar` is the first one's photo.
 */
export async function renderBoard({ title, rows, avatar = null }) {
  const { bold: [bold], text } = loadFonts()
  const shown = rows.slice(0, ROWS)
  const list = shown.map(({ name, value = '', note = '' }, at) => {
    const top = 892 + at * 84, baseline = top + 56
    const rank = [shape(String(at + 1), bold)], score = [shape(String(value), bold)], scoreAt = WIDTH - EDGE - widthOf(score, 54)
    const aside = note ? shapeAll(note, text) : null, asideAt = aside ? scoreAt - 24 - widthOf(aside, 30) : scoreAt
    // The name gets whatever the numbers leave over.
    const who = inOneLine(written(name), 42, asideAt - 200) ?? inAnyFont('someone')
    return `${at ? `<rect x="${EDGE}" y="${top - 1}" width="${WIDTH - 2 * EDGE}" height="2" fill="${INK}" fill-opacity="0.15"/>` : ''}
<g transform="rotate(${at % 2 ? 3 : -3} ${EDGE + 34} ${top + 42})"><rect x="${EDGE}" y="${top + 16}" width="68" height="58" fill="${INK}" fill-opacity="0.24"/><rect x="${EDGE}" y="${top + 11}" width="68" height="58" fill="${CHIPS[at]}"/>${paths(rank, EDGE + 34 - widthOf(rank, 38) / 2, baseline - 3, 38, INK)}</g>
${paths(who, 176, baseline, 42, INK)}${aside ? paths(aside, asideAt, baseline - 2, 30, SOFT) : ''}${value === '' ? '' : paths(score, scoreAt, baseline + 4, 54, INK)}`
  }).join('\n')
  const more = rows.length - shown.length, rest = more > 0 ? shapeAll(`and ${more} more`, text) : null
  const first = written(rows[0]?.name)
  return picture(`${strap('TOP')}
${await polaroid({ x: 350, y: 66, width: 380, height: 440, side: 338, turn: -4 }, { name: first, avatar, label: first }, '#ff9cc4')}
${scraps(fitName(title), 840)}
${list}
${rest ? paths(rest, (WIDTH - widthOf(rest, 30)) / 2, HEIGHT - 18, 30, SOFT) : ''}`)
}

/** Two people side by side with a heart, their score large below, and one line about them. */
export async function renderPair({ people: [a, b], score, line = '' }) {
  const { bold: [bold], text } = loadFonts()
  const frame = (x, turn) => ({ x, y: 150, width: 420, height: 490, side: 372, turn })
  const number = [shape(`${score}%`, bold)], about = shapeAll(plain(line), text)
  const size = about ? Math.min(46, Math.floor(46 * (WIDTH - 2 * EDGE) / widthOf(about, 46))) : 0
  return picture(`${await polaroid(frame(66, -5), { name: written(a.name), avatar: a.avatar, label: written(a.name) }, '#8fd3ff')}
${await polaroid(frame(594, 5), { name: written(b.name), avatar: b.avatar, label: written(b.name) }, '#ffe36b')}
<path transform="translate(492 340) rotate(-8) scale(4)" d="${HEART}" fill="#ff5c9d" stroke="#fffdfb" stroke-width="2.400" stroke-linejoin="round"/>
${scraps(fitName('love score'), 830)}
${paths(number, (WIDTH - widthOf(number, 260)) / 2, 1170, 260, INK)}
${about ? paths(about, (WIDTH - widthOf(about, size)) / 2, 1290, size, SOFT) : ''}`)
}

/** A birthday card: their photo large, taped to the cloth. */
export async function renderBirthday({ name, avatar = null }) {
  const who = written(name)
  return picture(`${strap('HBD')}
${await polaroid({ x: 160, y: 130, width: 640, height: 722, side: 578, turn: -4 }, { name: who, avatar, label: who }, '#ff9cc4')}
${scraps(fitName('happy birthday'), 1140)}
${scraps(fitName(who), 1370)}`)
}

/** The week in a group: the busiest one in a photo, and who was what. `rows` are { title, name, value }. */
export async function renderWeek({ rows, avatar = null }) {
  const { bold: [bold], text } = loadFonts()
  const list = rows.map(({ title, name, value }, at) => {
    const top = 900 + at * 126, score = [shape(String(value), bold)], scoreAt = WIDTH - EDGE - widthOf(score, 62)
    const who = inOneLine(written(name), 54, scoreAt - EDGE - 30) ?? inAnyFont('someone')
    return `${at ? `<rect x="${EDGE}" y="${top - 8}" width="${WIDTH - 2 * EDGE}" height="2" fill="${INK}" fill-opacity="0.15"/>` : ''}
${paths(shapeAll(title, text), EDGE, top + 36, 32, SOFT)}${paths(who, EDGE, top + 94, 54, INK)}${paths(score, scoreAt, top + 82, 62, INK)}`
  }).join('\n')
  const first = written(rows[0]?.name)
  return picture(`${strap('WEEK')}
${await polaroid({ x: 350, y: 66, width: 380, height: 440, side: 338, turn: -4 }, { name: first, avatar, label: first }, '#8fd3ff')}
${scraps(fitName('this week'), 840)}
${list}`)
}

/** As many photos as a strip holds. */
export const STRIP = 4

/** A photo booth strip taped to the cloth: up to four photos under each other, with a line at the bottom. */
export async function renderStrip({ photos, caption = '' }) {
  const faces = []
  // One after the other, because four big photos at once are a lot for a phone.
  for (const photo of photos.slice(0, STRIP)) faces.push(await sharp(photo).rotate().resize(470, 296, { fit: 'cover', position: 'attention' }).flatten({ background: '#fff' }).jpeg({ quality: 88 }).toBuffer())
  const height = 24 + faces.length * 314 + 112, x = 285, y = Math.round((HEIGHT - height) / 2) + 10
  const words = caption && inOneLine(plain(caption.normalize('NFKC')), 44, 470)
  return picture(`
<g transform="rotate(-2 540 ${y + height / 2})">
<rect x="${x + 8}" y="${y + 22}" width="494" height="${height - 8}" fill="${INK}" fill-opacity="0.4" filter="url(#soft)"/>
<rect x="${x}" y="${y}" width="510" height="${height}" rx="4" fill="#fffdfb"/>
${faces.map((face, at) => `<image x="${x + 20}" y="${y + 20 + at * 314}" width="470" height="296" xlink:href="data:image/jpeg;base64,${face.toString('base64')}"/>`).join('')}
${words ? paths(words, 540 - widthOf(words, 44) / 2, y + height - 40, 44, INK) : ''}
${tape(540, y, '#ffe36b', 1)}
</g>`)
}

/** A wanted poster taped to the cloth: their photo, what they did, and what they're worth. */
export async function renderWanted({ name, crime, bounty, avatar = null }) {
  const { bold: [bold], text } = loadFonts(), who = written(name)
  const face = avatar && await sharp(avatar).resize(620, 620, { fit: 'cover' }).flatten({ background: '#fff' }).modulate({ saturation: 0.35 }).jpeg({ quality: 90 }).toBuffer().catch(() => null)
  const middle = (words, y, size, colour) => paths(words, 540 - widthOf(words, size) / 2, y, size, colour)
  const heading = [shape('WANTED', bold)], reward = [shape(bounty.toLocaleString('en-US'), bold)]
  const initial = inAnyFont([...who][0].toUpperCase()) ?? inAnyFont('?'), did = shapeAll(crime, text)
  return picture(`<g transform="rotate(-1.5 540 725)">
<rect x="148" y="112" width="800" height="1260" fill="${INK}" fill-opacity="0.4" filter="url(#soft)"/>
<rect x="140" y="90" width="800" height="1260" rx="4" fill="#fff6e0"/>
<rect x="164" y="114" width="752" height="1212" fill="none" stroke="${INK}" stroke-width="5"/>
${middle(heading, 300, 620 / widthOf(heading, 1), INK)}
${face
    ? `<image x="230" y="350" width="620" height="620" xlink:href="data:image/jpeg;base64,${face.toString('base64')}"/>`
    : `<rect x="230" y="350" width="620" height="620" fill="#bfe3ff"/>${middle(initial, 790, 360, INK)}`}
<rect x="230" y="350" width="620" height="620" fill="none" stroke="${INK}" stroke-width="6"/>
${middle(inOneLine(who, 76, 680) ?? inAnyFont('someone'), 1070, 76, INK)}
${did ? middle(did, 1140, Math.min(38, 38 * 680 / widthOf(did, 38)), SOFT) : ''}
${middle(shapeAll('reward, in coins', text), 1208, 32, SOFT)}
${middle(reward, 1300, 92, INK)}
${tape(540, 90, '#ff9cc4', 1.2)}
</g>`)
}

/** One person's numbers: their photo, a heading, and `rows` of { label, value, emoji }, where the emoji goes on the left. */
export async function renderSheet({ title, name, rows, avatar = null, getEmoji = drawEmoji }) {
  const { bold: [bold], text } = loadFonts(), who = written(name)
  const wanted = rows.slice(0, ROWS).flatMap(({ emoji }) => emoji ?? [])
  // Without internet the numbers are still worth showing.
  const drawings = wanted.length ? await getEmoji(wanted).catch(() => null) : null
  const list = rows.slice(0, ROWS).map(({ label, value, emoji }, at) => {
    const top = 892 + at * 84, baseline = top + 56
    const number = shapeAll(String(value), bold), numberAt = WIDTH - EDGE - widthOf(number, 44)
    return `${at ? `<rect x="${EDGE}" y="${top - 1}" width="${WIDTH - 2 * EDGE}" height="2" fill="${INK}" fill-opacity="0.15"/>` : ''}
${drawings ? `<g transform="translate(${EDGE} ${top + 19}) scale(1.28)">${drawings.get(emoji) ?? ''}</g>` : ''}${paths(shapeAll(label, text), EDGE + (drawings ? 66 : 0), baseline, 38, SOFT)}${paths(number, numberAt, baseline + 2, 44, INK)}`
  }).join('\n')
  return picture(`${await polaroid({ x: 350, y: 66, width: 380, height: 440, side: 338, turn: -4 }, { name: who, avatar, label: who }, '#a9e8b4')}
${scraps(fitName(title), 840)}
${list}`)
}

/** The message with a picture (or what `draw` made of it, like a GIF) in front, and its text under it. Without one, the text goes alone, as it always did. */
export async function pictured({ text, mentions }, draw, data) {
  try {
    const image = await draw?.(data)
    if (image) return { ...(Buffer.isBuffer(image) ? { image } : image), caption: text, ...(mentions && { mentions }) }
  } catch (error) {
    console.error('Could not draw a board:', error.message)
  }
  return { text, ...(mentions && { mentions }) }
}
