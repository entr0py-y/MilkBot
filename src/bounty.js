import { tag } from './fun.js'
import { LINES } from './voice.js'

export const BOUNTY_MIN = 200
/** One that nobody collects goes back after a week. */
export const BOUNTY_MS = 7 * 24 * 60 * 60_000
/** The game says who won first. */
const AFTER_MS = 1500

const same = (one, other) => one.some(id => other.includes(id))

/**
 * Coins on someone's head, for whoever beats them in a game in that group. Any number of people can add to it.
 * The coins leave the wallet of whoever puts them there right away, and the `store` keeps them until someone collects or the week is over.
 * Whether someone may give away that much is up to whoever calls `place`.
 */
export function createBounties({ store = { data: {}, save() {} }, coins, say = () => {}, now = Date.now, later = setTimeout }) {
  const { data } = store
  data.list ??= []
  const on = (chat, ids) => data.list.filter(entry => entry.chat === chat && same(entry.on, ids))
  const sum = list => list.reduce((all, { amount }) => all + amount, 0)
  /** Takes some of them off the list, and returns those. */
  function take(gone) {
    if (!gone.length) return gone
    data.list = data.list.filter(entry => !gone.includes(entry))
    store.save()
    return gone
  }
  const giveBack = entries => { for (const { chat, by, amount } of entries) coins.add(chat, by, amount, 'bounty refund') }

  return {
    total: (chat, ids) => sum(on(chat, ids)),
    /** Everyone in a group with coins on their head, the most wanted first, as { name, total, by }. */
    board(chat) {
      const people = []
      for (const entry of data.list.filter(each => each.chat === chat)) {
        const known = people.find(({ ids }) => same(ids, entry.on))
        if (known) { known.total += entry.amount; if (!known.by.includes(entry.byName)) known.by.push(entry.byName) } else people.push({ ids: entry.on, name: entry.onName, total: entry.amount, by: [entry.byName] })
      }
      return people.sort((a, b) => b.total - a.total)
    },
    /** Puts coins on someone's head, and returns how many are on it now. */
    place(chat, { by, byName, on: ids, onName, amount }) {
      coins.add(chat, by, -amount, 'bounty placed')
      data.list.push({ chat, by: [...by], byName, on: [...ids], onName, amount, until: now() + BOUNTY_MS })
      store.save()
      return this.total(chat, ids)
    },
    /**
     * A game is over. Whoever won collects what's on the heads of the ones they beat, and several winners share it.
     * Both are lists of { ids }. The bot has no ids, and collects nothing.
     */
    beat(chat, game, winners, losers) {
      const by = winners.filter(({ ids }) => ids?.length)
      if (!by.length) return
      for (const { ids } of losers) {
        if (!ids?.length || by.some(winner => same(winner.ids, ids))) continue
        const total = sum(take(on(chat, ids)))
        if (!total) continue
        const share = Math.floor(total / by.length)
        // What can't be shared evenly goes to the first one.
        by.forEach((winner, at) => coins.add(chat, winner.ids, at ? share : total - share * (by.length - 1), 'bounty won'))
        later(() => say(chat, { text: LINES.bountyTaken({ who: by.map(winner => tag(winner.ids[0])), beaten: tag(ids[0]), game, total, share }), mentions: [...by.map(winner => winner.ids[0]), ids[0]] }), AFTER_MS)?.unref?.()
      }
    },
    /** Gives back the ones whose week is over, as [{ chat, name, total }]. Each only once. */
    expired() {
      const gone = take(data.list.filter(({ until }) => until <= now())), over = []
      giveBack(gone)
      for (const { chat, on: ids, onName, amount } of gone) {
        const known = over.find(each => each.chat === chat && same(each.ids, ids))
        if (known) known.total += amount; else over.push({ chat, ids, name: onName, total: amount })
      }
      return over.map(({ chat, name, total }) => ({ chat, name, total }))
    },
    /** Everything in a group goes back. */
    drop(chat) { giveBack(take(data.list.filter(entry => entry.chat === chat))) }
  }
}
