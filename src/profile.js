import sharp from 'sharp'

const esc = text => String(text ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch])
const shortName = name => {
  const clean = String(name ?? 'player').replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u200d\ufe0f\u20e3]/gu, '').replace(/\s+/g, ' ').trim()
  return (clean || 'player').slice(0, 24)
}

/** Renders a clean 800×440 PNG profile card using sharp + SVG (zero extra dependencies). */
export async function renderProfileCard({ name = 'player', coins = 100, coinRank = null, cards = 0, stones = 0, totalStones = 36, messages = 0, pokemon = null, avatar = null }) {
  const display = esc(shortName(name))
  const initial = esc((shortName(name)[0] ?? '?').toUpperCase())
  const stats = [
    ['COINS', String(coins), '#f59e0b'],
    ['RANK', coinRank ? `#${coinRank}` : '-', '#38bdf8'],
    ['CARDS', String(cards), '#a78bfa'],
    ['STONES', `${stones}/${totalStones}`, '#34d399'],
    ['MSGS / WK', String(messages), '#f472b6'],
    ['POKE', pokemon ? `${pokemon.party} team · ${pokemon.caught} dex` : 'not started', '#60a5fa']
  ]
  const tiles = stats.map(([label, value, color], idx) => {
    const col = idx % 3, row = Math.floor(idx / 3)
    const x = 40 + col * 246, y = 175 + row * 116
    return `<rect x="${x}" y="${y}" width="228" height="96" rx="16" fill="#1e293b" stroke="#334155" stroke-width="1.5"/>
      <rect x="${x + 18}" y="${y + 20}" width="6" height="56" rx="3" fill="${color}"/>
      <text x="${x + 38}" y="${y + 40}" fill="#94a3b8" font-family="Roboto, sans-serif" font-size="14" font-weight="700" letter-spacing="1">${esc(label)}</text>
      <text x="${x + 38}" y="${y + 72}" fill="#f8fafc" font-family="Roboto, sans-serif" font-size="${value.length > 10 ? 18 : 28}" font-weight="700">${esc(value)}</text>`
  }).join('\n')

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="440" viewBox="0 0 800 440">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#0f172a"/>
        <stop offset="100%" stop-color="#172033"/>
      </linearGradient>
    </defs>
    <rect width="800" height="440" rx="28" fill="url(#bg)"/>
    <circle cx="96" cy="96" r="46" fill="#334155" stroke="#475569" stroke-width="2"/>
    <text x="96" y="112" text-anchor="middle" fill="#e2e8f0" font-family="Roboto, sans-serif" font-size="42" font-weight="700">${initial}</text>
    <text x="164" y="92" fill="#f8fafc" font-family="Roboto, sans-serif" font-size="36" font-weight="700">${display}</text>
    <text x="164" y="124" fill="#94a3b8" font-family="Roboto, sans-serif" font-size="17">group profile card</text>
    <line x1="40" y1="158" x2="760" y2="158" stroke="#334155" stroke-width="1.5"/>
    ${tiles}
    <text x="760" y="422" text-anchor="end" fill="#475569" font-family="Roboto, sans-serif" font-size="13">milkbot</text>
  </svg>`

  const layers = []
  if (avatar) {
    try {
      const circle = Buffer.from('<svg width="88" height="88"><circle cx="44" cy="44" r="44" fill="#fff"/></svg>')
      const pic = await sharp(avatar).resize(88, 88, { fit: 'cover' }).composite([{ input: circle, blend: 'dest-in' }]).png().toBuffer()
      layers.push({ input: pic, left: 52, top: 52 })
    } catch { /* Keep the initial fallback if avatar can't be decoded. */ }
  }
  const base = sharp(Buffer.from(svg))
  return (layers.length ? base.composite(layers) : base).png().toBuffer()
}
