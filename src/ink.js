/** What people draw with on the /draw page, and how a line of theirs becomes a path. The same as in site/ink.js, which a test makes sure of. */
export const COLOURS = ['#1f1a1d', '#ffffff', '#8b8489', '#d93636', '#f28c28', '#f5cf2b', '#3f9b4f', '#58b7e8', '#2f5fc4', '#8a4fc0', '#ee7fb0', '#8a5a36']
export const WIDTHS = [6, 14, 30, 70]
/** The paper is this many units wide and high, on every screen. */
export const PAPER = 1000

/** A smooth path through [x, y, x, y, …]: from middle to middle, with the points themselves as the bends. */
export function pathOf(points) {
  const [x, y] = points
  if (points.length < 4) return `M${x} ${y}L${x + 0.1} ${y}`
  let path = `M${x} ${y}`
  for (let at = 2; at < points.length - 2; at += 2) path += `Q${points[at]} ${points[at + 1]} ${(points[at] + points[at + 2]) / 2} ${(points[at + 1] + points[at + 3]) / 2}`
  return `${path}L${points.at(-2)} ${points.at(-1)}`
}
