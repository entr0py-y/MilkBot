export const DUEL_MIN = 100
export const DUEL_MAX = 5000
/** How long a challenge waits for an answer. */
export const DUEL_WAIT_MS = 2 * 60_000

/**
 * Challenges between two people: one asks, the other says yes or no. Only who asked whom for how much is kept here,
 * and only for a couple of minutes. The coins are moved by whoever plays it out.
 */
export function createDuels({ now = Date.now } = {}) {
  const open = new Map()
  const same = (one, other) => one.some(id => other.includes(id))
  const alive = chat => (open.get(chat) ?? []).filter(duel => now() - duel.at < DUEL_WAIT_MS)
  const keep = (chat, list) => list.length ? open.set(chat, list) : open.delete(chat)

  return {
    /** A new challenge. Someone has only one out at a time, and nobody can be asked twice at once. */
    challenge(chat, from, fromName, to, amount) {
      const list = alive(chat)
      if (list.some(duel => same(duel.from, from))) return 'waiting'
      if (list.some(duel => same(duel.to, to) || same(duel.from, to))) return 'busy'
      keep(chat, [...list, { from, fromName, to, amount, at: now() }])
      return 'asked'
    },
    /** The challenge someone was asked, taken away. Null when there is none. */
    answer(chat, to) {
      const list = alive(chat), duel = list.find(each => same(each.to, to))
      keep(chat, list.filter(each => each !== duel))
      return duel ?? null
    },
    /** Takes back a challenge someone made. */
    withdraw(chat, from) {
      const list = alive(chat), duel = list.find(each => same(each.from, from))
      keep(chat, list.filter(each => each !== duel))
      return duel ?? null
    }
  }
}
