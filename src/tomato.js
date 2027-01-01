import path from 'node:path'
import sharp from 'sharp'
import { paths, plain, shapeAll, widthOf } from './lettering.js'
import { encode, framesToGif, MOVING } from './media.js'
import { DEFS, fitName, inAnyFont, inOneLine, INK, loadFonts, scraps } from './profile.js'

/** The most tomatoes one go can have. */
export const MOST = 9
/**
 * The two shapes it comes in, drawn 1080 wide like the bot's other cards: the card is `width` by `height` pixels, and `photo` is where the photo goes.
 * The scene is `spare` larger on every side, so it can shake. `rest` is how many frames it stays after the last hit.
 */
const CARD = { width: 640, height: 720, spare: 12, photo: { x: 230, y: 84, side: 620 }, fps: 20, rest: 30 }
const STICKER = { width: 512, height: 512, spare: 8, photo: { x: 140, y: 82, side: 800 }, fps: 15, rest: 11 }
const MAX_STICKER = 500_000
/** Where they land on the photo, from 0 to 1, and how large. The first few go right in the face. */
const SPOTS = [[0.5, 0.44, 112], [0.24, 0.26, 92], [0.77, 0.32, 98], [0.33, 0.72, 96], [0.7, 0.7, 104], [0.52, 0.1, 84], [0.08, 0.52, 86], [0.93, 0.55, 82], [0.5, 0.93, 90]]
/** A tomato in the air: how large it is in every frame until it hits. Close to whoever is watching first, then small. */
const FLIGHT = [2.1, 1.75, 1.45, 1.2, 1]
/** A splat in the frames after the hit: its size, how far the drips are, and up to which frame it looks like that. */
const LANDED = [[0.72, 0, 1], [1.14, 0.1, 3], [1, 0.3, 6], [1, 0.65, 10], [1, 1, Infinity]]
const SHAKE = [[0, 0], [8, -6], [-6, 5], [4, -3]]
/** Frames before the first throw. */
const BEFORE = 7
/** Room for one drawing next to a photo of 620 pixels, with every drop that flies off a splat. */
const CELL = 560, FLYING = 400

/** A smashed tomato: a ragged blob with drips, drops around it and a few seeds. The same every time for the same seed. `run` is how far the drips have come, up to 1. */
function splat(x, y, size, seed, run = 1) {
  const wobble = n => Math.abs(Math.sin(seed * 12.9 + n * 78.2)) % 1
  const at = (angle, far) => `${(x + Math.cos(angle) * far).toFixed(1)} ${(y + Math.sin(angle) * far).toFixed(1)}`
  const points = 18, edge = Array.from({ length: points }, (_, n) => {
    const angle = n / points * 2 * Math.PI, next = (n + 0.5) / points * 2 * Math.PI
    return `Q${at(angle, size * (n % 2 ? 0.98 + wobble(n) * 0.34 : 0.9))} ${at(next, size * (0.86 + wobble(n + 40) * 0.1))}`
  }).join('')
  const drips = [-0.45, 0.05, 0.5].map((side, n) => {
    const long = size * (0.8 + wobble(n + 7) * 0.9) * run, wide = size * 0.11, left = x + side * size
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

const svg = (width, height, body, box = `0 0 ${width} ${height}`) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="${box}">${body}</svg>`)

/** A whole tomato around 0, 0. */
const TOMATO = `<circle r="50" fill="#e0301e"/><path d="M-44 23a50 50 0 0 0 88 0q-44 34-88 0z" fill="#b81d12"/><ellipse cx="-19" cy="-17" rx="12" ry="8" transform="rotate(-35 -19 -17)" fill="#fff" fill-opacity="0.6"/>
<path d="M0-34l9-20 5 19 24-8-15 18 20 9-24 3-3 20-14-15-16 14 0-20-24-2 19-10-14-17 22 7z" fill="#3c9a3a"/><path d="M0-34q-3-14 7-24" fill="none" stroke="#2b7429" stroke-width="7" stroke-linecap="round"/>`

/** The photo before anything hits it: on the cloth with a name and a line under it, or for a sticker on nothing, with the name on its edge. */
async function scene({ name, title, seed, avatar }, shape) {
  const { bold: [bold] } = loadFonts(), { width, height, spare, photo: { x, y, side } } = shape, scale = width / 1080, [wide, tall] = [width + 2 * spare, height + 2 * spare]
  const face = avatar && await sharp(avatar).rotate().resize(440, 440, { fit: 'cover' }).flatten({ background: '#fff' }).jpeg({ quality: 90 }).toBuffer().catch(() => null)
  const who = plain(String(name ?? '').normalize('NFKC')) || 'someone', isSticker = shape === STICKER
  const label = isSticker ? inOneLine(who, 76, side) ?? inAnyFont('someone') : shapeAll(title, bold), size = isSticker ? 76 : 84
  const centred = baseline => paths(label, 540 - widthOf(label, size) / 2, baseline, size, INK)
  const drawing = `${DEFS}<g transform="rotate(-3 540 ${y + side / 2})"><rect x="${x - 34}" y="${y - 14}" width="${side + 80}" height="${side + 140}" fill="${INK}" fill-opacity="0.35" filter="url(#soft)"/>
<rect x="${x - 40}" y="${y - 40}" width="${side + 80}" height="${side + 140}" rx="4" fill="#fffdfb"/>
${face ? `<image x="${x}" y="${y}" width="${side}" height="${side}" xlink:href="data:image/jpeg;base64,${face.toString('base64')}"/>` : `<g transform="translate(${x} ${y}) scale(${side / 440}) translate(-320 -100)">${cartoon(seed)}</g>`}
${isSticker ? centred(y + side + 74) : ''}</g>
${isSticker ? '' : `${scraps(fitName(who), 990)}${centred(1150)}`}`
  const input = svg(wide, tall, drawing, `${-spare / scale} ${-spare / scale} ${wide / scale} ${tall / scale}`)
  const whole = isSticker ? sharp(input) : sharp(path.join(import.meta.dirname, 'cloth-pink.webp')).resize(wide, tall, { fit: 'cover', position: 'top' }).composite([{ input }])
  return whole.toColourspace('srgb').ensureAlpha().raw().toBuffer()
}

/** One sheet of small pictures, `cell` wide and high, as rows of plain pixels. */
async function sprites(cell, rows) {
  const across = rows[0].length, width = cell * across
  const body = rows.map((row, y) => row.map((drawing, x) => `<g transform="translate(${(x + 0.5) * cell} ${(y + 0.5) * cell})">${drawing}</g>`).join('')).join('')
  const data = await sharp(svg(width, cell * rows.length, body)).ensureAlpha().raw().toBuffer()
  return { data, width, cell }
}

/** Puts one picture of a sheet on the scene, with its middle at `x`, `y`. */
function put(onto, { width: wide, height: tall }, { data, width, cell }, [row, column], x, y) {
  const left = Math.round(x - cell / 2), top = Math.round(y - cell / 2)
  for (let line = Math.max(0, -top); line < cell && top + line < tall; line++) for (let dot = Math.max(0, -left); dot < cell && left + dot < wide; dot++) {
    const from = ((row * cell + line) * width + column * cell + dot) * 4
    if (!data[from + 3]) continue
    const to = ((top + line) * wide + left + dot) * 4, cover = data[from + 3] / 255, under = onto[to + 3] / 255 * (1 - cover), all = cover + under
    for (let colour = 0; colour < 3; colour++) onto[to + colour] = Math.round((data[from + colour] * cover + onto[to + colour] * under) / all)
    onto[to + 3] = Math.round(all * 255)
  }
}

/** What is seen of the scene, moved a few pixels while it shakes. */
function seen(whole, { width, height, spare }, [x, y]) {
  const out = Buffer.allocUnsafe(width * height * 4)
  for (let line = 0; line < height; line++) { const from = ((spare + y + line) * (width + 2 * spare) + spare + x) * 4; whole.copy(out, line * width * 4, from, from + width * 4) }
  return out
}

/**
 * Tomatoes flying at someone's photo (or their cartoon when they have none) and smashing on it, one after the other.
 * With `isSticker` it's a moving sticker, and otherwise a GIF the way WhatsApp has them, with what its message needs, or the last picture of it when no video can be made.
 */
export async function renderTomatoes({ name, title = '', seed = name, count = 1, avatar = null, isSticker = false }) {
  const shape = isSticker ? STICKER : CARD, { width, height, spare, photo, fps, rest } = shape, scale = width / 1080, unit = scale * photo.side / 620
  const spots = SPOTS.slice(0, Math.min(MOST, Math.max(1, count))), number = [...String(seed)].reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)) % 997, 7)
  // A lot of them come faster, so nobody waits for the last one.
  const gap = spots.length > 5 ? 7 : 9, hitAt = nth => BEFORE + FLIGHT.length + nth * gap, length = hitAt(spots.length - 1) + rest
  const [base, flying, landed] = await Promise.all([
    scene({ name, title, seed: String(seed), avatar }, shape),
    sprites(Math.ceil(FLYING * unit), [FLIGHT.map((size, at) => `<g transform="scale(${size * 1.55 * unit}) rotate(${at * 47 - 60})">${TOMATO}</g>`)]),
    sprites(Math.ceil(CELL * unit), spots.map(([, , size], nth) => LANDED.map(([grown, run], at) => `${at ? '' : `<circle r="${size * unit * 1.15}" fill="#fff" fill-opacity="0.75"/>`}<g transform="scale(${unit * grown})">${splat(0, 0, size, number + nth * 5 + 1, run)}</g>`)))
  ])
  const around = { width: width + 2 * spare, height: height + 2 * spare }
  const places = spots.map(([x, y]) => [spare + (photo.x + x * photo.side) * scale, spare + (photo.y + y * photo.side) * scale])
  let done = 0
  /** The scene at one moment, which has to come after the last one. What no longer changes goes on the scene for good, so later frames don't draw it again. */
  const at = frame => {
    while (done < spots.length && frame - hitAt(done) > LANDED.at(-2)[2]) put(base, around, landed, [done, LANDED.length - 1], ...places[done++])
    const whole = Buffer.from(base)
    for (let nth = done; nth < spots.length; nth++) {
      const since = frame - hitAt(nth), [x, y] = places[nth]
      if (since >= 0) put(whole, around, landed, [nth, LANDED.findIndex(([, , until]) => since <= until)], x, y)
      else if (since >= -FLIGHT.length) {
        // In from the left and the right by turns, and a bit from below, in a bow.
        const left = -since / FLIGHT.length
        put(whole, around, flying, [0, FLIGHT.length + since], x + (nth % 2 ? 1 : -1) * left * 560 * unit, y + (left * 320 - Math.sin(left * Math.PI) * 150) * unit)
      }
    }
    // Every shake is the whole photo again, which a sticker has no room for. There only the last one does.
    const shaking = spots.findIndex((_, nth) => (!isSticker || nth === spots.length - 1) && frame > hitAt(nth) && frame - hitAt(nth) < SHAKE.length)
    return seen(whole, shape, shaking < 0 ? SHAKE[0] : SHAKE[frame - hitAt(shaking)])
  }
  if (isSticker) {
    // Nothing moves before the first throw, nor at the end, so one frame each is enough, and stays longer.
    const moments = Array.from({ length: length - BEFORE + 2 }, (_, nth) => BEFORE - 1 + nth), step = Math.round(1000 / fps)
    const delay = moments.map((_, nth) => nth === 0 ? 450 : nth === moments.length - 1 ? 1800 : step), pixels = Buffer.concat(moments.map(at))
    return { sticker: await encode(quality => sharp(pixels, { raw: { width, height: height * moments.length, channels: 4, pageHeight: height } }).webp({ quality, ...MOVING, delay, loop: 0 }).toBuffer(), MAX_STICKER, 80) }
  }
  let last
  function* frames() { for (let frame = 0; frame < length; frame++) yield last = at(frame) }
  const still = pixels => sharp(pixels, { raw: { width, height, channels: 4 } }).removeAlpha()
  try {
    const video = await framesToGif(frames(), { width, height, fps })
    const thumbnail = await still(last).resize(96).jpeg({ quality: 60 }).toBuffer()
    return { video, gifPlayback: true, mimetype: 'video/mp4', width, height, jpegThumbnail: thumbnail.toString('base64') }
  } catch (error) {
    console.error('Could not make the tomatoes fly:', error.message)
    return still(at(length)).jpeg({ quality: 86 }).toBuffer()
  }
}
