import sharp from 'sharp'
import { loadFonts, paths, shapeAll, widthOf } from './lettering.js'

const TILE = 200, HIGH = 214, GAP = 12, COLUMNS = 6
export const mix = (colour, with_, share) => `#${[1, 3, 5].map(at => Math.round(parseInt(colour.slice(at, at + 2), 16) * (1 - share) + parseInt(with_.slice(at, at + 2), 16) * share).toString(16).padStart(2, '0')).join('')}`

/** Four ways to cut a stone, as [outline, facets], drawn around 0, 0. Facets go from the light side to the dark one. */
const CUTS = [
  [[-34, -44, 34, -44, 54, -14, 0, 52, -54, -14], [[-34, -44, 34, -44, 22, -14, -22, -14], [-34, -44, -22, -14, -54, -14], [34, -44, 54, -14, 22, -14], [-22, -14, 22, -14, 0, 52], [-54, -14, -22, -14, 0, 52], [22, -14, 54, -14, 0, 52]]],
  [[0, -54, 47, -27, 47, 27, 0, 54, -47, 27, -47, -27], [[0, -54, 47, -27, 22, -13, 0, -25, -22, -13, -47, -27], [-47, -27, -22, -13, -22, 13, -47, 27], [0, -25, 22, -13, 22, 13, 0, 25, -22, 13, -22, -13], [47, -27, 47, 27, 22, 13, 22, -13], [-47, 27, -22, 13, 0, 25, 0, 54], [47, 27, 0, 54, 0, 25, 22, 13]]],
  [[0, -56, 32, -20, 32, 20, 0, 56, -32, 20, -32, -20], [[0, -56, -32, -20, 0, -8], [-32, -20, 0, -8, 0, 32, -32, 20], [0, -56, 32, -20, 0, -8], [32, -20, 0, -8, 0, 32, 32, 20], [-32, 20, 0, 32, 0, 56], [32, 20, 0, 32, 0, 56]]],
  [[-28, -48, 28, -48, 50, -26, 50, 26, 28, 48, -28, 48, -50, 26, -50, -26], [[-28, -48, 28, -48, 18, -26, -18, -26], [-28, -48, -18, -26, -28, -16, -50, -26], [-18, -26, 18, -26, 28, -16, 28, 16, 18, 26, -18, 26, -28, 16, -28, -16], [28, -48, 50, -26, 28, -16, 18, -26], [-50, -26, -28, -16, -28, 16, -50, 26], [50, -26, 50, 26, 28, 16, 28, -16], [-50, 26, -28, 16, -18, 26, -28, 48], [28, 48, 18, 26, 28, 16, 50, 26], [-28, 48, -18, 26, 18, 26, 28, 48]]]
]
const shape = points => points.reduce((text, value, index) => `${text}${index ? index % 2 ? ' ' : ' L' : 'M'}${value}`, '') + 'z'

/** One stone in colour, cut the way its place in the list says, drawn around 0, 0. */
export const gemOf = (index, colour) => {
  const [, facets] = CUTS[index % CUTS.length]
  return facets.map((facet, step) => `<path d="${shape(facet)}" fill="${step < facets.length / 2 ? mix(colour, '#ffffff', 0.45 - step * 0.18 / (facets.length / 6)) : mix(colour, '#000000', (step - facets.length / 2) * 0.62 / facets.length + 0.1)}"/>`).join('')
}

/** All stones in one picture: the ones someone has in colour, the others as dark outlines with how far they are. */
export function stonePicture(stones) {
  const { bold, normal } = loadFonts(), rows = Math.ceil(stones.length / COLUMNS)
  const width = GAP + COLUMNS * (TILE + GAP), height = GAP + rows * (HIGH + GAP)
  const tiles = stones.map(({ name, colour, has, at, goal }, index) => {
    const x = GAP + index % COLUMNS * (TILE + GAP), y = GAP + Math.floor(index / COLUMNS) * (HIGH + GAP), [outline, facets] = CUTS[index % CUTS.length]
    const centred = (text, font, size, line, tint) => { let words = shapeAll(text, font), fit = Math.min(size, size * (TILE - 16) / widthOf(words, size)); return paths(words, x + TILE / 2 - widthOf(words, fit) / 2, y + line, fit, tint) }
    const gem = has
      ? gemOf(index, colour)
      : `<path d="${shape(outline)}" fill="#1a232a" stroke="#3b4a54" stroke-width="2"/>${facets.map(facet => `<path d="${shape(facet)}" fill="none" stroke="#2c3a43" stroke-width="1.5"/>`).join('')}`
    return `<rect x="${x}" y="${y}" width="${TILE}" height="${HIGH}" rx="14" fill="${has ? '#1c262d' : '#131b20'}"/><g transform="translate(${x + TILE / 2} ${y + 82})">${gem}</g>
${centred(name, bold, 25, 174, has ? '#ffffff' : '#6b7a84')}${centred(has ? 'found' : `${at} / ${goal}`, normal, 18, 198, has ? colour : '#566570')}`
  }).join('')
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="#0b141a"/>${tiles}</svg>`)).jpeg({ quality: 90 }).toBuffer()
}
