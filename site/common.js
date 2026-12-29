/** What the live page and the player pages share. */

/** The milk ranks and the XP they start at. The same as RANKS in the bot's src/xp.js, which a test makes sure of. */
export const RANKS = [
  { at: 0, emoji: '🍼', name: 'Sippy' },
  { at: 250, emoji: '🥛', name: 'Milk' },
  { at: 750, emoji: '🍓', name: 'Strawberry Milk' },
  { at: 1500, emoji: '🧋', name: 'Milkshake' },
  { at: 3000, emoji: '🍦', name: 'Soft Serve' },
  { at: 6000, emoji: '🧈', name: 'Butter' },
  { at: 12000, emoji: '🧀', name: 'Aged Cheese' },
  { at: 25000, emoji: '👑', name: 'Milk Lord' }
]

export const $ = id => document.getElementById(id)
export const n = value => Number(value ?? 0).toLocaleString('en-US')
export const plural = (count, one, many = `${one}s`) => count === 1 ? one : many
export function span(ms) {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s} s`
  const m = Math.floor(s / 60); if (m < 60) return `${m} min`
  const h = Math.floor(m / 60); if (h < 48) return `${h} h${m % 60 ? ` ${m % 60} min` : ''}`
  return `${Math.floor(h / 24)} days`
}
export const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...kids.filter(kid => kid !== null && kid !== undefined))
  return node
}
/** Text with `commands` in it. */
export const coded = text => text.split('`').map((part, at) => at % 2 ? el('code', { textContent: part }) : part)

/** A name on its piece of yellow paper, like on the bot's cards. Long ones are cut from smaller paper. */
export function paper(node, name) {
  const { length } = [...name]
  node.className = `paper${length > 26 ? ' tiny' : length > 13 ? ' small' : ''}`
  node.textContent = name
}

/** A list of labels and values. */
export const facts = (node, rows) => node.replaceChildren(...rows.filter(Boolean).flatMap(([label, value]) => [el('dt', { textContent: label }), el('dd', {}, value)]))

/** All the ranks. With someone's XP, the ones they still have to reach are faded and theirs is marked. */
export function ladder(node, xp = null, mark = '') {
  const own = xp === null ? -1 : RANKS.findLastIndex(({ at }) => xp >= at)
  node.replaceChildren(...RANKS.map(({ at, emoji, name }, index) => {
    const step = el('li', { className: own < 0 ? '' : index === own ? 'own' : index > own ? 'ahead' : '' },
      el('span', { className: 'emoji', textContent: emoji, ariaHidden: 'true' }),
      el('b', { textContent: name }),
      el('span', { textContent: index === own && mark ? mark : at ? `${n(at)} xp` : 'from the start' }))
    if (index === own) step.setAttribute('aria-current', 'true')
    return step
  }))
}

/** How far this device's clock is off, so a wrong one doesn't make the bot look gone. */
let clockOff = 0
export const now = () => Date.now() + clockOff
export async function ask(url) {
  const response = await fetch(url, { cache: 'no-store' })
  const said = Date.parse(response.headers.get('date') ?? '')
  // A few seconds are the network or the cache, not the clock.
  clockOff = Number.isFinite(said) && Math.abs(said - Date.now()) > 30_000 ? said - Date.now() : 0
  return response
}
