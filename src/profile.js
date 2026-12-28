import sharp from 'sharp'
import { fitName, initialOf, loadFonts, paths, shapeAll, widthOf } from './lettering.js'

/**
 * A member's numbers in a group as one picture.
 * All text is drawn as shapes, because on Android the image library has no fonts and would leave it out.
 */
export async function renderProfileCard({ name = '', coins = 100, coinRank = null, cards = 0, stones = 0, totalStones = 36, messages = 0, pokemon = null, avatar = null }) {
  const { bold, normal } = loadFonts()
  const write = (text, x, y, size, colour, font = bold, limit = Infinity) => {
    const words = shapeAll(text, font), wide = widthOf(words, size)
    return paths(words, x, y, wide > limit ? size * limit / wide : size, colour)
  }
  const tiles = [
    ['COINS', String(coins), '#f59e0b'],
    ['RANK', coinRank ? `#${coinRank}` : '-', '#38bdf8'],
    ['CARDS', String(cards), '#a78bfa'],
    ['STONES', `${stones}/${totalStones}`, '#34d399'],
    ['MSGS THIS WEEK', String(messages), '#f472b6'],
    ['POKE', pokemon ? `${pokemon.party} in team, ${pokemon.caught} caught` : 'not started', '#60a5fa']
  ].map(([label, value, colour], index) => {
    const x = 40 + index % 3 * 246, y = 175 + Math.floor(index / 3) * 116
    return `<rect x="${x}" y="${y}" width="228" height="96" rx="16" fill="#1e293b" stroke="#334155" stroke-width="1.5"/>
<rect x="${x + 18}" y="${y + 20}" width="6" height="56" rx="3" fill="${colour}"/>
${write(label, x + 38, y + 38, 17, '#94a3b8', normal)}${write(value, x + 38, y + 73, 34, '#f8fafc', bold, 172)}`
  }).join('\n')

  let face = null
  if (avatar) {
    try {
      const circle = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="92" height="92"><circle cx="46" cy="46" r="46"/></svg>')
      face = await sharp(avatar).resize(92, 92, { fit: 'cover' }).ensureAlpha().composite([{ input: circle, blend: 'dest-in' }]).png().toBuffer()
    } catch { /* A picture nobody can read. The first letter does the job. */ }
  }
  // Fancy letters are normal ones in disguise, and the fonts only know the normal ones.
  const written = name.normalize('NFKC'), initial = initialOf(written)
  const picture = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="440">
<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0f172a"/><stop offset="1" stop-color="#172033"/></linearGradient></defs>
<rect width="800" height="440" fill="url(#bg)"/>
<circle cx="96" cy="92" r="46" fill="#334155"/>${face ? '' : paths(initial, 96 - widthOf(initial, 48) / 2, 109, 48, '#e2e8f0')}
${paths(fitName(written, 44, 590), 166, 106, 44, '#f8fafc')}
<rect x="40" y="157" width="720" height="1.5" fill="#334155"/>
${tiles}
</svg>`
  return sharp(Buffer.from(picture)).composite(face ? [{ input: face, left: 50, top: 46 }] : []).png().toBuffer()
}
