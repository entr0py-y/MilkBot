import path from 'node:path'
import sharp from 'sharp'
import { openFont, shape } from './caption.js'
import { paths, plain, shapeAll, widthOf } from './lettering.js'

/** The empty card: pink felt, a sheet of paper with a scalloped edge, and a bead strap. One picture, so the phone has little to do. */
const DESK = path.join(import.meta.dirname, 'profile.webp')
const WIDTH = 1080, HEIGHT = 1440, EDGE = 76
const INK = '#3b0b24', SOFT = '#74324f'
/** The scraps of paper names are cut from: what they look like, their uneven corners, and how crooked they lie. White comes last, the photo's frame is white too. */
const SCRAPS = [
  ['#ffe777', [[1, 0], [60, 3], [100, 5], [99, 100], [45, 97], [0, 100], [1.5, 50]], -1.6],
  ['url(#lined)', [[0, 3], [100, 0], [99, 45], [100, 98], [50, 100], [1, 96]], -0.8],
  ['#b5f0c1', [[1.5, 5], [45, 0], [100, 4], [98.5, 100], [40, 97], [0, 100]], 2],
  ['url(#checks)', [[0, 0], [52, 3], [100, 0], [99, 48], [100, 100], [30, 96], [1.5, 99]], -2.2],
  ['#a9dcff', [[1, 4], [70, 0], [100, 5], [98, 96], [50, 100], [0, 95]], 1.5],
  ['#fffdf8', [[0, 7], [38, 2], [100, 0], [98.5, 52], [100, 95], [55, 100], [1.5, 97]], 1.2]
]
/** The taped photo. It is drawn straight and then turned as a whole. */
const PHOTO = { x: 92, y: 84, width: 440, height: 500, side: 392, turn: -4 }

let fonts
/** The round font only knows Latin letters. The others take over for Hindi and whatever else is in a name. */
const loadFonts = () => (fonts ??= {
  bold: [openFont('MPLUSRounded1c-ExtraBold.ttf'), openFont('Baloo2.ttf', 800), openFont('NotoSansDevanagari.ttf', 800), openFont('Roboto.ttf', 800)],
  text: openFont('MPLUSRounded1c-Medium.ttf')
})
const inAnyFont = text => loadFonts().bold.map(font => shapeAll(text, font)).find(Boolean) ?? null

const PAD = 0.24, SPACE = 0.1, TALL = 1.3
/** Words side by side on as many lines as they need, as scraps with some paper around each. */
function lay(words, size) {
  const lines = [[]]
  let used = 0
  for (const word of words) {
    const width = (word.width + 2 * PAD) * size
    if (used && used + width > WIDTH - 2 * EDGE) { lines.push([]); used = 0 }
    lines.at(-1).push({ word, x: used, width })
    used += width + SPACE * size
  }
  return { size, lines, fits: lines.every(line => line.at(-1).x + line.at(-1).width <= WIDTH - 2 * EDGE) }
}

/** A name as large as it fits on two lines, and cut short when it would get too small for that. */
function fitName(name) {
  // Whole words go first, "Sam (work phone)" is better off as "Sam" than as "Sam (work ph".
  const shorter = text => (/\S\s*[([{][^([{]*$/.test(text) ? text.replace(/[([{][^([{]*$/, '') : text.includes(' ') ? text.replace(/\s+\S*$/, '') : [...text].slice(0, -1).join('')).replace(/[\s([{|,&~-]+$/, '')
  for (let text = plain(name); text; text = shorter(text)) {
    const words = inAnyFont(text)
    if (!words) continue
    for (let size = 150; size >= 72; size -= 6) {
      const laid = lay(words, size)
      if (laid.fits && laid.lines.length * size <= 204) return laid
    }
  }
  return lay(inAnyFont('someone'), 150)
}

/** The name as cut-out words, the last line ending at the given height. */
function scraps({ size, lines }, bottom) {
  const tall = size * TALL, step = tall + size * 0.05
  let index = 0
  return lines.flatMap((line, row) => line.map(({ word, x, width }) => {
    const [paper, corners, turn] = SCRAPS[index++ % SCRAPS.length], top = bottom - tall - (lines.length - 1 - row) * step
    const cut = `<path d="M${corners.map(([across, down]) => `${(across * width / 100).toFixed(1)} ${(down * tall / 100).toFixed(1)}`).join('L')}z"`
    // A long scrap turned as far as a short one would stick out of its line.
    return `<g transform="translate(${(EDGE + x).toFixed(1)} ${top.toFixed(1)}) rotate(${(turn * Math.min(1, 380 / width)).toFixed(2)} ${(width / 2).toFixed(1)} ${tall / 2})">${cut} transform="translate(0 6)" fill="${INK}" fill-opacity="0.24"/>${cut} fill="${paper}"/>${paths([word], PAD * size, size * 0.99, size, INK)}</g>`
  })).join('\n')
}

/** Striped tape with zigzag ends, centred on x, y. */
function tape(x, y) {
  const teeth = [0, 1, 2, 3, 4, 5, 6]
  const ends = [...teeth.map(i => `${i % 2 ? 6 : 0} ${i * 9}`), ...teeth.toReversed().map(i => `${i % 2 ? 160 : 166} ${i * 9}`)]
  return `<g transform="translate(${x - 83} ${y - 27}) rotate(-3 83 27)"><path d="M${ends.join('L')}z" fill="#8fd3ff" fill-opacity="0.92"/><path d="M${ends.join('L')}z" fill="url(#stripes)"/></g>`
}

/**
 * A member's numbers in a group as one picture: their photo taped to pink felt, their name cut out of paper, and a short list.
 * All text is drawn as shapes, because on Android the image library has no fonts and would leave it out.
 */
export async function renderProfileCard({ name = '', line = '', coins = 100, coinRank = null, cards = 0, stones = 0, totalStones = 36, messages = 0, pokemon = null, avatar = null }) {
  const { bold: [bold], text } = loadFonts()
  const count = number => number.toLocaleString('en-US')
  const rows = [
    [coinRank ? `coins, #${coinRank} here` : 'coins', count(coins)],
    ['messages this week', count(messages)],
    ['hero cards', count(cards)],
    [`stones, of ${totalStones}`, count(stones)],
    ['pokemon caught', count(pokemon?.caught ?? 0)]
  ].map(([label, value], index) => {
    const y = 918 + index * 98, number = [shape(value, bold)]
    return `${index ? `<rect x="${EDGE}" y="${y - 1}" width="${WIDTH - 2 * EDGE}" height="2" fill="${INK}" fill-opacity="0.15"/>` : ''}
${paths(shapeAll(label, text), EDGE, y + 63, 38, SOFT)}${paths(number, WIDTH - EDGE - widthOf(number, 58), y + 70, 58, INK)}`
  }).join('\n')

  const { x, y, width, height, side, turn } = PHOTO, margin = (width - side) / 2
  let face = null
  if (avatar) {
    try {
      face = await sharp(avatar).resize(side, side, { fit: 'cover' }).flatten({ background: '#fffdfb' }).jpeg({ quality: 92 }).toBuffer()
    } catch { /* A picture nobody can read. The first letter does the job. */ }
  }
  // Fancy letters are normal ones in disguise, and the fonts only know the normal ones.
  const written = name.normalize('NFKC'), initial = inAnyFont([...plain(written)][0]?.toUpperCase() ?? '?') ?? inAnyFont('?')
  const picture = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${WIDTH}" height="${HEIGHT}">
<defs>
<pattern id="lined" width="40" height="30" patternUnits="userSpaceOnUse"><rect width="40" height="30" fill="#fffefa"/><rect y="26" width="40" height="3" fill="#4f9ad6" fill-opacity="0.4"/></pattern>
<pattern id="checks" width="44" height="44" patternUnits="userSpaceOnUse"><rect width="44" height="44" fill="#fffdf8"/><path d="M0 0h22v44h-22zM0 0h44v22h-44z" fill="#ff5c9d" fill-opacity="0.24"/><rect width="22" height="22" fill="#ff5c9d" fill-opacity="0.2"/></pattern>
<pattern id="stripes" width="22" height="22" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><rect width="10" height="22" fill="#fff" fill-opacity="0.45"/></pattern>
<filter id="soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="14"/></filter>
</defs>
<g transform="rotate(${turn} ${x + width / 2} ${y + height / 2})">
<rect x="${x + 6}" y="${y + 20}" width="${width - 12}" height="${height - 8}" fill="${INK}" fill-opacity="0.42" filter="url(#soft)"/>
<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="3" fill="#fffdfb"/>
${face
    ? `<image x="${x + margin}" y="${y + margin}" width="${side}" height="${side}" xlink:href="data:image/jpeg;base64,${face.toString('base64')}"/>`
    : `<rect x="${x + margin}" y="${y + margin}" width="${side}" height="${side}" fill="#bfe3ff"/>${paths(initial, x + (width - widthOf(initial, 230)) / 2, y + margin + side / 2 + 82, 230, INK)}`}
${tape(x + width / 2, y)}
</g>
${scraps(fitName(written), 762)}
${line ? paths(shapeAll(line, text), EDGE + 4, 826, 40, INK) : ''}
${rows}
</svg>`
  return sharp(DESK).composite([{ input: Buffer.from(picture) }]).jpeg({ quality: 88 }).toBuffer()
}
