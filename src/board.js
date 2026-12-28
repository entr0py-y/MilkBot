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

/** Words broken into as many lines as fit the width, at most `most` of them. */
function wrap(words, font, size, width, most) {
  const lines = []
  for (const word of words.split(' ')) {
    const longer = lines.length ? `${lines.at(-1)} ${word}` : word
    if (lines.length && widthOf(shapeAll(longer, font) ?? [], size) <= width) lines[lines.length - 1] = longer
    else lines.push(word)
  }
  return lines.slice(0, most)
}

/**
 * The group's day as a newspaper front page. `talkers` are { name, value } and `wins` { name, value }, best first,
 * `photo` is the latest one sent today and `avatar` the headline person's, used when there's none.
 */
export async function renderPaper({ date, headline, talkers, wins, total, photo = null, avatar = null }) {
  const { bold: [bold], text } = loadFonts()
  const middle = (words, y, size, colour) => paths(words, 540 - widthOf(words, size) / 2, y, size, colour)
  const rule = (y, height = 3) => `<rect x="116" y="${y}" width="848" height="${height}" fill="${INK}"/>`
  const shot = photo ?? avatar
  const picture_ = shot && await sharp(shot).rotate().resize(848, 500, { fit: 'cover', position: 'attention' }).flatten({ background: '#fff' }).grayscale().jpeg({ quality: 88 }).toBuffer().catch(() => null)
  const title = [shape('THE GROUP TIMES', bold)]
  // Names the headline font can't draw would leave a hole, so they're swapped for "someone".
  const words = shapeAll(headline, bold) ? headline : 'someone would not stop typing'
  const size = 76, lines = wrap(words, bold, size, 848, 2)
  const big = lines.map((line, at) => {
    const shaped = shapeAll(line, bold) ?? shapeAll('news', bold)
    return middle(shaped, 356 + at * 88, Math.min(size, size * 848 / widthOf(shaped, size)), INK)
  }).join('')
  const top = lines.length > 1 ? 480 : 400, under = picture_ ? top + 500 + 46 : top
  const column = (heading, rows, x, empty) => {
    const head = paths(shapeAll(heading, bold), x, under + 60, 36, INK)
    if (!rows.length) return head + paths(shapeAll(empty, text), x, under + 122, 30, SOFT)
    return head + rows.slice(0, 4).map(({ name, value }, at) => {
      const y = under + 122 + at * 62, aside = shapeAll(String(value), text), asideAt = x + 400 - widthOf(aside, 28)
      return paths(inOneLine(written(name), 34, asideAt - x - 16) ?? inAnyFont('someone'), x, y, 34, INK) + paths(aside, asideAt, y, 28, SOFT)
    }).join('')
  }
  const foot = shapeAll(`${total} messages today. price: one coin, not that you'd pay`, text)
  return picture(`<g transform="rotate(-1 540 725)">
<rect x="80" y="82" width="936" height="1316" fill="${INK}" fill-opacity="0.4" filter="url(#soft)"/>
<rect x="72" y="60" width="936" height="1316" rx="3" fill="#f7f2e4"/>
${middle(title, 172, Math.min(100, 848 / widthOf(title, 1)), INK)}
${rule(200, 6)}${middle(shapeAll(date, text), 248, 30, SOFT)}${rule(268)}
${big}
${picture_ ? `<image x="116" y="${top}" width="848" height="500" xlink:href="data:image/jpeg;base64,${picture_.toString('base64')}"/>` : ''}
${rule(under, 3)}
${column('top yappers', talkers, 116, 'nobody. dead group.')}
${column('results', wins, 564, 'no games won today')}
<rect x="539" y="${under + 28}" width="2" height="300" fill="${INK}" fill-opacity="0.3"/>
${middle(foot, 1350, Math.min(28, 28 * 848 / widthOf(foot, 28)), SOFT)}
${tape(540, 60, '#ffe36b', 1.2)}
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

/** A smashed tomato: a ragged blob with drips, drops around it and a few seeds. The same every time for the same place. */
function splat(x, y, size, seed) {
  const wobble = n => Math.abs(Math.sin(seed * 12.9 + n * 78.2)) % 1
  const at = (angle, far) => `${(x + Math.cos(angle) * far).toFixed(1)} ${(y + Math.sin(angle) * far).toFixed(1)}`
  const points = 18, edge = Array.from({ length: points }, (_, n) => {
    const angle = n / points * 2 * Math.PI, next = (n + 0.5) / points * 2 * Math.PI
    return `Q${at(angle, size * (n % 2 ? 0.98 + wobble(n) * 0.34 : 0.9))} ${at(next, size * (0.86 + wobble(n + 40) * 0.1))}`
  }).join('')
  const drips = [-0.45, 0.05, 0.5].map((side, n) => {
    const long = size * (0.8 + wobble(n + 7) * 0.9), wide = size * 0.11, left = x + side * size
    return `<rect x="${left - wide}" y="${y}" width="${2 * wide}" height="${long}" rx="${wide}"/><circle cx="${left}" cy="${y + long}" r="${wide * 1.35}"/>`
  }).join('')
  const drops = Array.from({ length: 7 }, (_, n) => `<circle cx="${at(wobble(n + 3) * 6.28, size * (1.45 + wobble(n + 11) * 0.5)).split(' ')[0]}" cy="${at(wobble(n + 3) * 6.28, size * (1.45 + wobble(n + 11) * 0.5)).split(' ')[1]}" r="${size * (0.05 + wobble(n + 19) * 0.09)}"/>`).join('')
  const seeds = Array.from({ length: 8 }, (_, n) => {
    const [cx, cy] = at(wobble(n + 23) * 6.28, size * wobble(n + 31) * 0.55).split(' ')
    return `<ellipse cx="${cx}" cy="${cy}" rx="${size * 0.055}" ry="${size * 0.032}" transform="rotate(${Math.round(wobble(n) * 180)} ${cx} ${cy})" fill="#ffe8a3"/>`
  }).join('')
  return `<g fill="#d9271c"><path d="M${at(0, size * 0.75)}${edge}z"/>${drips}${drops}</g><circle cx="${x}" cy="${y}" r="${size * 0.5}" fill="#f0482f"/>${seeds}<circle cx="${x - size * 0.28}" cy="${y - size * 0.3}" r="${size * 0.1}" fill="#fff" fill-opacity="0.5"/>`
}

/** Someone's own cartoon, the same every time. It's made up from a number, and has nothing to do with how they look. */
function cartoon(seed) {
  let number = [...seed].reduce((sum, letter) => (Math.imul(sum, 31) + letter.codePointAt(0)) >>> 0, 7)
  const pick = list => { const found = list[number % list.length]; number = (Math.imul(number, 2654435761) >>> 0) >>> 7 ^ number >>> 3; return found }
  const back = pick(['#bfe3ff', '#d9f5c9', '#ffe9a8', '#e8d9ff']), skin = pick(['#ffd9a8', '#f2c091', '#d99b6c', '#b97a4f', '#ffe3c4'])
  const shirt = pick(['#8a7bd1', '#ff8a65', '#4db6ac', '#5c8df6', '#f06292']), hair = pick(['#3b0b24', '#7a4a21', '#e0a030', '#c0392b', '#5b6170'])
  const style = pick([
    `<path d="M400 290q0-150 140-150t140 150q-60-70-140-70t-140 70z"/>`,
    `<path d="M398 300l12-130 45 40 30-75 40 68 55-62 20 75 62-28 20 112q-60-80-142-80t-142 80z"/>`,
    `<circle cx="440" cy="205" r="55"/><circle cx="505" cy="170" r="62"/><circle cx="585" cy="172" r="60"/><circle cx="645" cy="212" r="52"/>`,
    `<path d="M392 420q-30-270 148-270t148 270q-40-20-45-150-60 40-206 0-5 130-45 150z"/>`,
    `<path d="M516 165q-8-60 40-75-20 35 6 78z"/>`
  ])
  const eyes = pick([
    `<path d="M470 265l40 40m0-40l-40 40M570 265l40 40m0-40l-40 40"/>`,
    `<circle cx="490" cy="285" r="26" fill="#fff"/><circle cx="590" cy="285" r="26" fill="#fff"/><circle cx="498" cy="292" r="7" fill="${INK}"/><circle cx="582" cy="278" r="7" fill="${INK}"/>`,
    `<path d="M465 285q25-30 50 0M565 285q25-30 50 0"/>`,
    `<path d="M466 270l44 18-44 18M614 270l-44 18 44 18"/>`
  ])
  const mouth = pick([
    `<path d="M485 380q55-40 110 0"/>`, `<path d="M478 372q20-22 40 0t40 0 40 0"/>`, `<ellipse cx="540" cy="377" rx="32" ry="40" fill="#7a1f3d"/>`, `<path d="M490 365h100"/><path d="M548 366v26q18 16 36 0v-26" fill="#ff7a9c"/>`
  ])
  const glasses = pick([true, false, false]) ? `<circle cx="490" cy="285" r="47"/><circle cx="590" cy="285" r="47"/><path d="M537 285h6"/>` : ''
  return `<rect x="320" y="100" width="440" height="440" fill="${back}"/><path d="M370 540q10-120 170-120t170 120z" fill="${shirt}"/>
<circle cx="540" cy="300" r="140" fill="${skin}" stroke="${INK}" stroke-width="8"/><g fill="${hair}">${style}</g>
<g stroke="${INK}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" fill="none">${eyes}${mouth}${glasses}</g>`
}

/** A cracked egg: the white running down, the yolk, and bits of shell. */
const egg = (x, y, size) => `<path fill="#fffdf3" stroke="#d8c9a0" stroke-width="3" d="M${x - size} ${y}q${size * 0.1}-${size} ${size}-${size * 0.8}t${size * 1.1} ${size * 0.5}q${size * 0.2} ${size * 0.5}-${size * 0.3} ${size * 0.6}v${size * 0.8}q-${size * 0.2} ${size * 0.3}-${size * 0.4} 0v-${size * 0.5}q-${size * 0.3} ${size * 0.2}-${size * 0.5} 0v${size * 0.3}q-${size * 0.2} ${size * 0.25}-${size * 0.4} 0z"/><circle cx="${x}" cy="${y}" r="${size * 0.46}" fill="#ffb300"/><circle cx="${x - size * 0.15}" cy="${y - size * 0.16}" r="${size * 0.11}" fill="#fff" fill-opacity="0.7"/><path fill="#f3e3c3" d="M${x + size} ${y - size}l${size * 0.4} ${size * 0.1}-${size * 0.25} ${size * 0.35}zM${x - size * 1.3} ${y - size * 0.6}l${size * 0.45}-${size * 0.15}-${size * 0.1} ${size * 0.45}z"/>`

/** A flip-flop that has just landed, with lines around the hit. */
const slipper = (x, y, size, seed) => `<g transform="translate(${x} ${y}) rotate(${(seed * 57) % 90 - 45}) scale(${size / 60})">
<path d="M0-95c38 0 50 35 45 70-6 40-2 50 0 78 3 30-18 47-45 47s-48-17-45-47c2-28 6-38 0-78-5-35 7-70 45-70z" fill="#2f9fd8" stroke="${INK}" stroke-width="6"/>
<path d="M-34-8Q-16-52 0-62 16-52 34-8M0-62v-12" fill="none" stroke="#ffe25c" stroke-width="11" stroke-linecap="round"/>
<path d="M-78-70l-26-18M-82-20h-30M78-70l26-18M82-20h30" stroke="${INK}" stroke-width="7" stroke-linecap="round"/></g>`

/** A faceful of cake: cream everywhere, a lump of sponge and a cherry. */
const cake = (x, y, size, seed) => `<g fill="#fff3f8">${splat(x, y, size, seed).replace(/fill="#[0-9a-f]{3,6}"/g, 'fill="#fff3f8"')}</g><path d="M${x - size * 0.5} ${y}h${size}v${size * 0.45}h-${size}z" fill="#f4c983"/><path d="M${x - size * 0.5} ${y + size * 0.18}h${size}v${size * 0.1}h-${size}z" fill="#ff8fb3"/><circle cx="${x}" cy="${y - size * 0.14}" r="${size * 0.17}" fill="#d81b43"/>`

/** What can be thrown at someone's cartoon. */
export const THROWN = { tomatoes: splat, eggs: egg, slippers: slipper, cake }

/**
 * The wall of shame: their photo (or cartoon stand-in when they have none) takes whatever is thrown, with the name under it.
 */
export async function renderShame({ name, seed = name, thrown = 'tomatoes', avatar = null }) {
  const { bold: [bold] } = loadFonts(), title = shapeAll('wall of shame', bold), hit = THROWN[thrown] ?? splat
  const face = avatar && await sharp(avatar).rotate().resize(440, 440, { fit: 'cover' }).flatten({ background: '#fff' }).jpeg({ quality: 90 }).toBuffer().catch(() => null)
  const framed = `<g transform="translate(540 440) scale(1.3) translate(-540 -340) rotate(-4 540 340)">
<rect x="300" y="96" width="480" height="520" fill="${INK}" fill-opacity="0.35" filter="url(#soft)"/>
<rect x="290" y="70" width="500" height="540" rx="3" fill="#fffdfb"/>${face ? `<image x="320" y="100" width="440" height="440" xlink:href="data:image/jpeg;base64,${face.toString('base64')}"/>` : cartoon(seed)}
</g>`
  return picture(`${framed}
${scraps(fitName(written(name)), 1100)}
${paths(title, 540 - widthOf(title, 92) / 2, 1280, 92, INK)}
${[[400, 250, 96, 1], [715, 560, 76, 2], [560, 725, 50, 5], [90, 930, 42, 3], [925, 900, 70, 4], [955, 195, 54, 6]].map(at => hit(...at)).join('')}`)
}

/** The message with a picture in front, and its text under it. Without one, the text goes alone, as it always did. */
export async function pictured({ text, mentions }, draw, data) {
  try {
    const image = await draw?.(data)
    if (image) return { image, caption: text, ...(mentions && { mentions }) }
  } catch (error) {
    console.error('Could not draw a board:', error.message)
  }
  return { text, ...(mentions && { mentions }) }
}
