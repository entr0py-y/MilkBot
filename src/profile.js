import path from 'node:path'
import sharp from 'sharp'
import { openFont, shape } from './caption.js'
import { createEmoji } from './emoji.js'
import { paths, plain, shapeAll, widthOf } from './lettering.js'
import { gemOf, mix } from './stoneart.js'

/** The empty card, a cloth and a sheet of paper with a scalloped edge, as one picture each, so the phone has little to do. The value is the colour to write on it. */
const CLOTHS = { pink: '#3b0b24', lilac: '#3b0b24', mint: '#3b0b24', gingham: '#3b0b24', lemon: '#3b0b24', midnight: '#fff0f6' }
const TAPES = { blue: '#8fd3ff', pink: '#ff9cc4', yellow: '#ffe36b', green: '#a9e8b4' }
export const WIDTH = 1080, HEIGHT = 1440, EDGE = 76
/** The profile card is taller than the others, so what's on it has room. The extra cloth and paper are the card's own, mirrored. */
const TALL_CARD = 1920, MORE_CLOTH = 160
export const INK = '#3b0b24', SOFT = '#74324f'
/** The scraps of paper names are cut from: what they look like, their uneven corners, and how crooked they lie. White comes last, the photo's frame is white too. */
const SCRAPS = [
  ['#ffe777', [[1, 0], [60, 3], [100, 5], [99, 100], [45, 97], [0, 100], [1.5, 50]], -1.6],
  ['url(#lined)', [[0, 3], [100, 0], [99, 45], [100, 98], [50, 100], [1, 96]], -0.8],
  ['#b5f0c1', [[1.5, 5], [45, 0], [100, 4], [98.5, 100], [40, 97], [0, 100]], 2],
  ['url(#checks)', [[0, 0], [52, 3], [100, 0], [99, 48], [100, 100], [30, 96], [1.5, 99]], -2.2],
  ['#a9dcff', [[1, 4], [70, 0], [100, 5], [98, 96], [50, 100], [0, 95]], 1.5],
  ['#fffdf8', [[0, 7], [38, 2], [100, 0], [98.5, 52], [100, 95], [55, 100], [1.5, 97]], 1.2]
]
/** The taped photos, the second one for whoever they are married to. They are drawn straight and then turned as a whole. */
const PHOTO = { x: 92, y: 84, width: 440, height: 500, side: 392, turn: -4 }
const SPOUSE = { x: 562, y: 150, width: 232, height: 276, side: 204, turn: 5 }

/** The paper and tape patterns, and the soft shadow. */
export const DEFS = `<defs>
<pattern id="lined" width="40" height="30" patternUnits="userSpaceOnUse"><rect width="40" height="30" fill="#fffefa"/><rect y="26" width="40" height="3" fill="#4f9ad6" fill-opacity="0.4"/></pattern>
<pattern id="checks" width="44" height="44" patternUnits="userSpaceOnUse"><rect width="44" height="44" fill="#fffdf8"/><path d="M0 0h22v44h-22zM0 0h44v22h-44z" fill="#ff5c9d" fill-opacity="0.24"/><rect width="22" height="22" fill="#ff5c9d" fill-opacity="0.2"/></pattern>
<pattern id="stripes" width="22" height="22" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><rect width="10" height="22" fill="#fff" fill-opacity="0.45"/></pattern>
<filter id="soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="12"/></filter>
</defs>`

let fonts
/** The round font only knows Latin letters. The others take over for Hindi and whatever else is in a name. */
export const loadFonts = () => (fonts ??= {
  bold: [openFont('MPLUSRounded1c-ExtraBold.ttf'), openFont('Baloo2.ttf', 800), openFont('NotoSansDevanagari.ttf', 800), openFont('Roboto.ttf', 800)],
  text: openFont('MPLUSRounded1c-Medium.ttf')
})
export const inAnyFont = text => loadFonts().bold.map(font => shapeAll(text, font)).find(Boolean) ?? null

const loadEmoji = createEmoji()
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
export function fitName(name) {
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
export function scraps({ size, lines }, bottom) {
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
export function tape(x, y, colour, scale) {
  const teeth = [0, 1, 2, 3, 4, 5, 6]
  const ends = [...teeth.map(i => `${i % 2 ? 6 : 0} ${i * 9}`), ...teeth.toReversed().map(i => `${i % 2 ? 160 : 166} ${i * 9}`)].join('L')
  return `<g transform="translate(${x} ${y}) scale(${scale}) rotate(-3) translate(-83 -27)"><path d="M${ends}z" fill="${colour}" fill-opacity="0.92"/><path d="M${ends}z" fill="url(#stripes)"/></g>`
}

/** A photo in a white frame with tape on top. Without a photo it shows the first letter of the name, and `label` goes below it. */
export async function polaroid({ x, y, width, height, side, turn }, { name, avatar, label }, colour) {
  const margin = (width - side) / 2, scale = side / PHOTO.side
  let face = null
  if (avatar) {
    try {
      face = await sharp(avatar).resize(side, side, { fit: 'cover' }).flatten({ background: '#fffdfb' }).jpeg({ quality: 92 }).toBuffer()
    } catch { /* A picture nobody can read. The first letter does the job. */ }
  }
  const initial = inAnyFont([...plain(name)][0]?.toUpperCase() ?? '?') ?? inAnyFont('?'), size = 230 * scale
  const words = label && inOneLine(label, 30, side)
  return `<g transform="rotate(${turn} ${x + width / 2} ${y + height / 2})">
<rect x="${x + 6}" y="${y + 20 * scale}" width="${width - 12}" height="${height - 8}" fill="${INK}" fill-opacity="0.42" filter="url(#soft)"/>
<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="3" fill="#fffdfb"/>
${face
    ? `<image x="${x + margin}" y="${y + margin}" width="${side}" height="${side}" xlink:href="data:image/jpeg;base64,${face.toString('base64')}"/>`
    : `<rect x="${x + margin}" y="${y + margin}" width="${side}" height="${side}" fill="#bfe3ff"/>${paths(initial, x + (width - widthOf(initial, size)) / 2, y + margin + side / 2 + size * 0.36, size, INK)}`}
${words ? paths(words, x + (width - widthOf(words, 30)) / 2, y + height - 17, 30, INK) : ''}
${tape(x + width / 2, y, colour, Math.max(0.6, scale))}
</g>`
}
/** A name that has to fit on one short line: all of it, the first word, or as much of that as there is room for. */
export function inOneLine(name, size, limit) {
  const all = plain(name), [first] = all.split(' ')
  for (const text of [all, ...[...first].map((_, cut, letters) => letters.slice(0, letters.length - cut).join(''))]) {
    const words = inAnyFont(text)
    if (words && widthOf(words, size) <= limit) return words
  }
  return null
}

/** The string of beads from the top, with a word on it and a star at the end. Longer words get smaller beads, so the star stays above the name. */
export function strap(word) {
  const scale = Math.min(1, 4 / word.length + 0.12), at = 905, [round, cube] = [40 * scale, 55 * scale]
  const colours = ['#ff5c9d', ...word, '#7ccbff', '#ffe25c']
  let y = 34
  const beads = colours.map(bead => {
    const tall = bead.length > 1 ? round : cube, middle = y + tall / 2, r = round / 2
    y += tall
    if (bead.length > 1) return `<circle cx="${at}" cy="${middle}" r="${r}" fill="${bead}"/><circle cx="${at - r * 0.3}" cy="${middle - r * 0.35}" r="${r / 4}" fill="#fff" fill-opacity="0.7"/>`
    const letter = [shape(bead, loadFonts().bold[0])], size = 38 * scale, half = 27 * scale
    return `<rect x="${at - half}" y="${middle - half}" width="${2 * half}" height="${2 * half}" rx="${half / 2}" fill="#fffdfb" stroke="#e7a3bf" stroke-width="2"/>${paths(letter, at - widthOf(letter, size) / 2, middle + size * 0.37, size, INK)}`
  }).join('')
  const star = 'M45 208l9.4 20.5 22.3 2.6-16.5 15.3 4.4 22-19.6-11-19.6 11 4.4-22-16.5-15.3 22.3-2.6z', place = `translate(${at - 94.5} ${y - 416}) scale(2.1)`
  return `<g filter="url(#soft)" opacity="0.4" transform="translate(5 14)" fill="${INK}" stroke="${INK}"><path d="M${at} 40V${y}" stroke-width="${30 * scale}"/><path d="${star}" transform="${place}" stroke-width="9"/></g>
<path d="M${at} 0V${y + 14}" stroke="${INK}" stroke-width="5"/>${beads}
<g transform="${place}"><path d="${star}" fill="#ff5c9d" stroke="#ff5c9d" stroke-width="9" stroke-linejoin="round"/><path d="M34 240q5-9 12-11" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/></g>`
}

const STAMP = { width: 282, height: 138, top: 1712, teeth: 9, bite: 5.5 }
const TURNS = [-2.5, 1.8, -1.2]
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const dayOn = day => { const [, month, date] = day.split('-').map(Number); return month ? `${date} ${MONTHS[month - 1]}` : '' }

/** The last stones someone got, as postage stamps stuck on the paper. A place without one shows an empty dashed outline. */
function stampsOf(stamps) {
  const { bold: [bold], text } = loadFonts(), { width, height, top, teeth, bite } = STAMP
  const gap = (WIDTH - 2 * EDGE - 3 * width) / 2
  // Perforations: a row of round bites along every edge.
  const holes = [...Array(Math.round(width / teeth / 2) + 1).keys()].flatMap(i => [[i * width / Math.round(width / teeth / 2), 0], [i * width / Math.round(width / teeth / 2), height]])
    .concat([...Array(Math.round(height / teeth / 2) + 1).keys()].flatMap(i => [[0, i * height / Math.round(height / teeth / 2)], [width, i * height / Math.round(height / teeth / 2)]]))
  const mask = `<mask id="perforated"><rect x="-10" y="-10" width="${width + 20}" height="${height + 20}" fill="#000"/><rect width="${width}" height="${height}" fill="#fff"/>${holes.map(([x, y]) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${bite}" fill="#000"/>`).join('')}</mask>`
  const fit = (words, size, room) => Math.min(size, size * room / widthOf(words, size))
  return `<defs>${mask}</defs>` + [0, 1, 2].map(place => {
    const stone = stamps[place], x = EDGE + place * (width + gap), centre = `${width / 2} ${height / 2}`
    if (!stone) return `<g transform="translate(${x} ${top}) rotate(${TURNS[place]} ${centre})"><rect x="8" y="8" width="${width - 16}" height="${height - 16}" rx="6" fill="none" stroke="${SOFT}" stroke-opacity="0.45" stroke-width="3" stroke-dasharray="12 9"/>${paths(shapeAll('?', bold), width / 2 - 12, height / 2 + 17, 48, SOFT)}</g>`
    const name = shapeAll(stone.name, bold), date = stone.day ? shapeAll(dayOn(stone.day), text) : null, room = width - 128
    const nameSize = fit(name, 36, room)
    return `<g transform="translate(${x} ${top}) rotate(${TURNS[place]} ${centre})">
<rect width="${width}" height="${height}" fill="${INK}" fill-opacity="0.24" mask="url(#perforated)" transform="translate(0 6)"/>
<rect width="${width}" height="${height}" fill="#fffdfb" mask="url(#perforated)"/>
<rect x="12" y="12" width="${width - 24}" height="${height - 24}" rx="4" fill="${mix(stone.colour, '#ffffff', 0.7)}"/>
<rect x="12" y="12" width="${width - 24}" height="${height - 24}" rx="4" fill="none" stroke="${mix(stone.colour, '#000000', 0.15)}" stroke-opacity="0.5" stroke-width="2"/>
<g transform="translate(64 ${height / 2}) scale(0.68)">${gemOf(stone.index ?? place, stone.colour)}</g>
${paths(name, 114, height / 2 + (date ? 4 : 13), nameSize, INK)}
${date ? paths(date, 115, height / 2 + 40, 26, SOFT) : ''}
</g>`
  }).join('\n')
}

/**
 * Someone's numbers as one picture: their photo taped to cloth, their name cut out of paper, and a short list. `cloth`, `tape` and `beads` come from
 * the shop, and `spouse` is who they are married to, as { name, avatar }.
 * All text is drawn as shapes, because on Android the image library has no fonts and would leave it out.
 */
export async function renderProfileCard({ name = '', line = '', coins = 100, coinRank = null, cards = 0, stones = 0, totalStones = 36, messages = 0, caught = 0, xp = null, stamps = null, avatar = null, spouse = null, cloth = 'pink', tape: colour = 'blue', beads = 'MILK' }) {
  const { bold: [bold], text } = loadFonts()
  const count = number => number.toLocaleString('en-US')
  // The rank's emoji is a drawing, the fonts have none. Without it the name of the rank still says it.
  const badge = xp && await loadEmoji([xp.emoji]).then(drawings => drawings.get(xp.emoji), () => null)
  const list = [
    ...(xp ? [[`xp, ${xp.rank}`, count(xp.total), badge]] : []),
    [coinRank ? `coins, #${count(coinRank)} overall` : 'coins', count(coins)],
    ['messages this week', count(messages)],
    ['hero cards', count(cards)],
    [`stones, of ${totalStones}`, count(stones)],
    ['pokemon caught', count(caught)]
  ]
  // With stamps under the list, the rows sit a bit closer together.
  const top = stamps ? 1064 : 1090, step = stamps ? 102 : 124, labelSize = 38, numberSize = 58, down = 66
  const rows = list.map(([label, value, drawing], index) => {
    const y = top + index * step, number = [shape(value, bold)], name = shapeAll(label, text)
    const emoji = drawing ? `<g transform="translate(${(EDGE + widthOf(name, labelSize) + 14).toFixed(1)} ${y + down - labelSize + 2}) scale(${(labelSize * 1.1 / 36).toFixed(3)})">${drawing}</g>` : ''
    return `${index ? `<rect x="${EDGE}" y="${y - 1}" width="${WIDTH - 2 * EDGE}" height="2" fill="${INK}" fill-opacity="0.15"/>` : ''}
${paths(name, EDGE, y + down, labelSize, SOFT)}${emoji}${paths(number, WIDTH - EDGE - widthOf(number, numberSize), y + down + 7, numberSize, INK)}`
  }).join('\n')

  // Something that was sold once and is gone since then shouldn't cost anyone their card.
  const [desk, tone] = [Object.hasOwn(CLOTHS, cloth) ? cloth : 'pink', TAPES[colour] ?? TAPES.blue]
  // Fancy letters are normal ones in disguise, and the fonts only know the normal ones.
  const written = name.normalize('NFKC'), partner = spouse && { avatar: spouse.avatar, name: spouse.name.normalize('NFKC'), label: spouse.name.normalize('NFKC') }
  const picture = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${WIDTH}" height="${TALL_CARD}">
${DEFS}
${strap(beads)}
<g transform="translate(0 90)">
${partner ? await polaroid(SPOUSE, partner, tone) : ''}
${await polaroid(PHOTO, { name: written, avatar }, tone)}
${partner ? `<path transform="translate(512 296) rotate(-8) scale(3.1)" d="M12 21C5 15 1 11.500 1 7.200 1 3.800 3.600 1.500 6.600 1.500 8.800 1.500 10.800 2.700 12 4.700 13.200 2.700 15.200 1.500 17.400 1.500 20.400 1.500 23 3.800 23 7.200 23 11.500 19 15 12 21z" fill="#ff5c9d" stroke="#fffdfb" stroke-width="2.400" stroke-linejoin="round"/>` : ''}
</g>
${scraps(fitName(written), 892)}
${line ? paths(shapeAll(line, text), EDGE + 4, 972, 40, CLOTHS[desk]) : ''}
${rows}
${stamps ? stampsOf(stamps) : ''}
</svg>`
  return sharp(path.join(import.meta.dirname, `cloth-${desk}.webp`)).extend({ top: MORE_CLOTH, bottom: TALL_CARD - HEIGHT - MORE_CLOTH, extendWith: 'mirror' }).composite([{ input: Buffer.from(picture) }]).jpeg({ quality: 88 }).toBuffer()
}
