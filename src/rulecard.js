import path from 'node:path'
import sharp from 'sharp'
import { createEmoji, graphemes, isEmoji } from './emoji.js'
import { paths, shapeAll, widthOf } from './lettering.js'
import { DEFS, fitName, INK, loadFonts, scraps, SOFT, tape, WIDTH } from './profile.js'

const NOTE = { left: 64, right: WIDTH - 64, pitch: 58, pad: 46 }
const TEXT = 36, ROOM = NOTE.right - NOTE.left - 2 * NOTE.pad - 40
/** What the fonts can't draw, in words. Everything else that's an emoji just goes. */
const IN_WORDS = [[/🪙/gu, 'coins'], [/🥇/gu, '1st'], [/🥈/gu, '2nd'], [/🥉/gu, '3rd'], [/❤️?/gu, 'heart'], [/❌/gu, 'x'], [/🔁/gu, 'repeat']]
const plainText = line => IN_WORDS.reduce((text, [emoji, word]) => text.replace(emoji, word), line).replace(/(\d*)(★+)/g, (_, number, stars) => `${number || stars.length} star`)
  .replace(/[*`_~]/g, '').replace(/\p{Extended_Pictographic}\uFE0F?/gu, '').replace(/\uFE0F/g, '').replace(/\s{2,}/g, ' ').trim()

/** Text in the first of the fonts that can write all of it, or without the letters none of them knows. */
function shaped(text, fonts) {
  for (const font of fonts) { const words = shapeAll(text, font); if (words) return words }
  const kept = [...text].filter(letter => fonts.some(font => shapeAll(letter, font))).join('')
  return kept === text ? [] : shaped(kept, fonts)
}

/** Words on as many lines as they need to fit the width. */
function wrap(text, fonts, size, room) {
  const lines = []
  let line = ''
  for (const word of text.split(' ')) {
    const tried = line ? `${line} ${word}` : word
    if (line && widthOf(shaped(tried, fonts), size) > room) { lines.push(line); line = word } else line = tried
  }
  return line ? [...lines, line] : lines
}

const drawn = new Map()
let emojis
/** The rules as a picture, drawn once per page and kept, since they only change with an update. */
export async function drawRules(page) {
  if (!drawn.has(page)) {
    emojis ??= createEmoji()
    drawn.set(page, renderRulesCard(page, { load: emojis }).catch(error => { drawn.delete(page); throw error }))
  }
  return drawn.get(page)
}

/**
 * A game's help page as a picture: its name cut out of paper on the cloth, and the rules written on a taped sheet of notebook paper.
 * `emojis` are the drawn emojis it can use, as from createEmoji. The first one in the title goes on the corner as a sticker.
 */
export async function renderRulesCard(page, { load = null } = {}) {
  const { bold: bolds, text } = loadFonts(), regular = [text, ...bolds]
  const [head = '', ...body] = page.split('\n')
  const title = plainText(head).toUpperCase() || 'RULES', sticker = graphemes(head).find(isEmoji)
  const name = fitName(title), titleBottom = 84 + name.lines.length * name.size * 1.35
  // Rows: a heading or command line in bold, a rule with a dot, or a little gap.
  // A rule that ends in a comma goes on in the next line. On a phone it had to be cut there, on the card it doesn't.
  const joined = body.reduce((all, line) => /^>.*,\s*$/.test(all.at(-1) ?? '') && /^>\s?\S/.test(line) ? [...all.slice(0, -1), `${all.at(-1).trimEnd()} ${line.replace(/^>\s?/, '')}`] : [...all, line], [])
  const rows = joined.flatMap(raw => {
    if (!raw.trim()) return [{ gap: true }]
    const rule = /^>\s?/.test(raw), words = plainText(raw.replace(/^>\s?/, ''))
    if (!words) return []
    const heading = /^\*[^*]+\*$/.test(raw.trim())
    if (heading) return [{ line: plainText(raw.replace(/\p{Extended_Pictographic}\uFE0F?|★/gu, '')), heading, first: true }]
    // A command line: what to type in bold, what it does in normal letters, when it fits on one line.
    if (!rule && raw.includes('`')) {
      const runs = raw.split('`').map((part, at) => ({ text: plainText(part), code: at % 2 === 1 })).filter(({ text }) => text)
      if (widthOf(runs.flatMap(({ text, code }) => shaped(text, code ? bolds : regular)), TEXT) + runs.length * TEXT * 0.3 <= ROOM) return [{ runs, first: true }]
    }
    return wrap(words, rule ? regular : bolds, TEXT, ROOM).map((line, at) => ({ line, rule, heading, first: at === 0 }))
  })
  while (rows[0]?.gap) rows.shift()
  const top = titleBottom + 70, height = rows.reduce((sum, row) => sum + (row.gap ? NOTE.pitch / 2 : NOTE.pitch), 0)
  const noteHeight = height + 2 * NOTE.pad + 20, full = Math.round(top + noteHeight + 90)
  let y = top + NOTE.pad + 42
  const lines = rows.map(row => {
    if (row.gap) { y += NOTE.pitch / 2; return '' }
    const x = NOTE.left + NOTE.pad + 30
    if (row.runs) {
      let at = x - 8
      const drawn = row.runs.map(({ text, code }) => {
        // A comma right after a command sits close to it.
        if (/^[,.]/.test(text)) at -= TEXT * 0.3
        const words = shaped(text, code ? bolds : regular), part = paths(words, at, y, TEXT, code ? INK : SOFT)
        at += widthOf(words, TEXT) + TEXT * 0.3
        return part
      }).join('')
      y += NOTE.pitch
      return drawn
    }
    const drawn = row.rule
      ? `${row.first ? `<circle cx="${x - 2}" cy="${y - 12}" r="6" fill="#ff5c9d"/>` : ''}${paths(shaped(row.line, regular), x + 22, y, TEXT, INK)}`
      : paths(shaped(row.line, bolds), x - 8, y, row.heading ? TEXT + 2 : TEXT, row.heading ? '#d63f7d' : INK)
    y += NOTE.pitch
    return drawn
  }).join('\n')
  let corner = ''
  if (sticker && load) {
    try {
      const drawing = (await load([sticker])).get(sticker)
      if (drawing) corner = `<g transform="translate(${NOTE.right - 120} ${top - 118}) rotate(8 70 70) scale(${140 / 36})"><g filter="url(#soft)" opacity="0.35" transform="translate(1 2)">${drawing}</g>${drawing}</g>`
    } catch { /* No sticker then. The card is fine without one. */ }
  }
  const lined = `<pattern id="ruled" width="40" height="${NOTE.pitch}" patternUnits="userSpaceOnUse" y="${top + NOTE.pad + 54}"><rect width="40" height="${NOTE.pitch}" fill="#fffefa"/><rect width="40" height="2" fill="#4f9ad6" fill-opacity="0.32"/></pattern>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${full}">
${DEFS.replace('</defs>', `${lined}</defs>`)}
${scraps(name, titleBottom)}
<g transform="rotate(-0.8 ${WIDTH / 2} ${top + noteHeight / 2})">
<rect x="${NOTE.left + 8}" y="${top + 22}" width="${NOTE.right - NOTE.left - 16}" height="${noteHeight - 10}" fill="${INK}" fill-opacity="0.4" filter="url(#soft)"/>
<rect x="${NOTE.left}" y="${top}" width="${NOTE.right - NOTE.left}" height="${noteHeight}" rx="4" fill="url(#ruled)"/>
<rect x="${NOTE.left + NOTE.pad}" y="${top}" width="2.5" height="${noteHeight}" fill="#ff5c9d" fill-opacity="0.45"/>
${lines}
${tape(WIDTH / 2, top, '#ff9cc4', 1.1)}
</g>
${corner}
</svg>`
  // The cloth without its paper part, as far down as the card goes.
  const cloth = await sharp(path.join(import.meta.dirname, 'cloth-pink.webp')).extract({ left: 0, top: 0, width: WIDTH, height: 820 }).toBuffer()
  return sharp(cloth).resize(WIDTH, full, { fit: 'cover' }).composite([{ input: Buffer.from(svg) }]).jpeg({ quality: 88 }).toBuffer()
}
