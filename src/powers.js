/**
 * Power-ups from /shop. Unlike the looks they run out: after some hours (`lasts`), or after being used `uses` times.
 * What someone has is kept in their wallet under the item's id, as the time it ends or the uses left, so it's the same in every group.
 */
export const HOUR = 60 * 60_000
/** The most a charm adds to one win, and insurance gives back of one loss. */
export const BOOST_MOST = 2500
/** The most one robbery moves, however rich the other one is. With a crowbar it's more. */
export const ROB_MOST = 2000, CROWBAR_MOST = 3000
/** How often a robbery works, out of 100. */
export const ROB_CHANCE = 55, CROWBAR_CHANCE = 75
export const POWERS = [
  { id: 'shield', name: 'shield', sign: '🛡️', price: 1500, lasts: 8 * HOUR, does: "nobody can rob you for 8h" },
  { id: 'dog', name: 'guard dog', sign: '🐕', price: 1200, lasts: 24 * HOUR, does: 'caught robbing you pays double, 24h' },
  { id: 'crowbar', name: 'crowbar', sign: '🔧', price: 2000, uses: 3, daily: true, does: `3 robs: ${CROWBAR_CHANCE}% to work, up to ${CROWBAR_MOST} coins` },
  { id: 'mask', name: 'mask', sign: '🎭', price: 1500, uses: 2, daily: true, does: 'caught 2 times? you pay nothing' },
  { id: 'charm', name: 'lucky charm', sign: '🍀', price: 4000, uses: 3, daily: true, does: `3 /bet wins pay 50% more, max +${BOOST_MOST}` },
  { id: 'insurance', name: 'insurance', sign: '☂️', price: 4000, uses: 3, daily: true, does: `3 /bet losses give half back, max ${BOOST_MOST}` },
  { id: 'vest', name: 'vest', sign: '🦺', price: 3000, uses: 1, daily: true, does: 'takes one bullet for you in /roulette' },
  { id: 'parachute', name: 'parachute', sign: '🪂', price: 3000, uses: 2, daily: true, does: `2 /crash losses give half back, max ${BOOST_MOST}` }
]

export const findPower = word => POWERS.find(({ id, name }) => word === id || word === name)

/** What's left of one: milliseconds or uses, and 0 when there's nothing. */
export function leftOf(coins, chat, ids, id, now) {
  const kept = coins.get(chat, ids, id) ?? 0
  return POWERS.find(power => power.id === id).lasts ? Math.max(0, kept - now) : kept
}

/** How many can be held at once, and how long a slot stays shut after what was in it is gone. */
export const SLOTS = 3, COOLDOWN = HOUR

/**
 * The slots someone can't fill right now: how many hold something, and when each cooling one opens, the soonest first.
 * Something that runs on time cools from the moment it ran out, and something used up from its last use, which is written down in `cooling`.
 */
export function slotsOf(coins, chat, ids, now) {
  const held = POWERS.filter(({ id }) => leftOf(coins, chat, ids, id, now)).length
  const ranOut = POWERS.filter(({ lasts }) => lasts).map(({ id }) => coins.get(chat, ids, id)).filter(end => end && end <= now).map(end => end + COOLDOWN)
  const cooling = [...coins.get(chat, ids, 'cooling') ?? [], ...ranOut].filter(open => open > now).sort((a, b) => a - b)
  return { held, cooling, free: Math.max(0, SLOTS - held - cooling.length) }
}

/** Takes one use, and returns how many are left. The last one leaves its slot cooling. */
export function spend(coins, chat, ids, id) {
  const left = Math.max(0, (coins.get(chat, ids, id) ?? 0) - 1)
  const now = coins.now(), cooling = (coins.get(chat, ids, 'cooling') ?? []).filter(open => open > now)
  coins.set(chat, ids, { [id]: left || undefined, ...(!left && { cooling: [...cooling, now + COOLDOWN] }) })
  return left
}
