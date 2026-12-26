import sharp from 'sharp'
import { fitName, initialOf, loadFonts, paths, shapeAll, widthOf } from './lettering.js'

const W = 300, H = 300, GAP = 16, FACE = 192
const TINT = {
  normal: '#8a8a72', fire: '#d9652b', water: '#4a7fe0', grass: '#5aa644', electric: '#d9ae1e', ice: '#6fbcbc', fighting: '#b0342c', poison: '#8d3f8d', ground: '#c0a050',
  flying: '#8b7ad6', psychic: '#dd4a77', bug: '#8f9e1e', rock: '#a08c38', ghost: '#66528a', dragon: '#6333e0', dark: '#66503f', steel: '#9a9ab4'
}

/** A team as one picture. `mons` have { name, level, hp, most, type, sprite }, at most six. */
export async function teamPicture(mons) {
  const { bold, normal } = loadFonts()
  const columns = Math.min(3, mons.length), rows = Math.ceil(mons.length / columns)
  const width = GAP + columns * (W + GAP), height = GAP + rows * (H + GAP)
  const at = index => ({ x: GAP + index % columns * (W + GAP), y: GAP + Math.floor(index / columns) * (H + GAP) })
  const faces = await Promise.all(mons.map(({ sprite }) => sprite
    // Pixel art stays crisp when every pixel just becomes a bigger square.
    ? sharp(sprite).resize(FACE, FACE, { fit: 'contain', kernel: 'nearest', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer().catch(() => null) : null))
  const cells = mons.map((mon, index) => {
    const { x, y } = at(index), tint = TINT[mon.type] ?? TINT.normal, share = mon.hp / mon.most
    const level = shapeAll(`lv ${mon.level}`, normal), hp = shapeAll(mon.hp ? `${mon.hp}/${mon.most}` : 'fainted', normal)
    const initial = faces[index] ? '' : paths(initialOf(mon.name), x + W / 2 - widthOf(initialOf(mon.name), 110) / 2, y + 140, 110, '#fff')
    return `<rect x="${x}" y="${y}" width="${W}" height="${H}" rx="24" fill="#1f2a33"/>
<path d="M${x} ${y + 24}a24 24 0 0 1 24-24h${W - 48}a24 24 0 0 1 24 24v176h-${W}z" fill="${tint}" opacity="${mon.hp ? 0.85 : 0.3}"/>${initial}
${paths(shapeAll(String(index + 1), bold), x + 16, y + 34, 28, '#fff')}
${paths(fitName(mon.name, 30, 180), x + 18, y + 236, 30, '#fff')}${paths(level, x + W - 18 - widthOf(level, 24), y + 236, 24, '#d5dde3')}
<rect x="${x + 18}" y="${y + 252}" width="${W - 36}" height="10" rx="5" fill="#0f1418"/><rect x="${x + 18}" y="${y + 252}" width="${Math.max(mon.hp ? 10 : 0, (W - 36) * share).toFixed(1)}" height="10" rx="5" fill="${share > 0.5 ? '#57c26a' : share > 0.2 ? '#e8b93c' : '#e0523f'}"/>
${paths(hp, x + W - 18 - widthOf(hp, 20), y + 286, 20, '#d5dde3')}`
  }).join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="#0f1418"/>${cells}</svg>`
  const layers = faces.flatMap((input, index) => input ? [{ input, left: at(index).x + (W - FACE) / 2, top: at(index).y + 6 }] : [])
  return sharp(Buffer.from(svg)).composite(layers).jpeg({ quality: 90 }).toBuffer()
}
