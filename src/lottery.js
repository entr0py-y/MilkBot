import { randomInt } from 'node:crypto'
import { dayOf } from './activity.js'

export const TICKET = 20
export const MOST_TICKETS = 5
/** The draw is every evening, in the phone's time. */
export const DRAW_HOUR = 22

/**
 * A lottery in every group, drawn once a day. Tickets go into the pot, and so does half of what people lose on /bet there.
 * It takes two people with tickets to draw: alone, the ticket money goes back and the rest of the pot waits for tomorrow.
 */
export function createLottery({ store, coins, random = randomInt }) {
  const { data } = store
  const roundOf = chat => (data[chat] ??= { pot: 0, tickets: [] })
  const same = (one, other) => one.some(id => other.includes(id))
  const holder = (round, ids) => round.tickets.find(entry => same(entry.ids, ids))

  return {
    /** What a group's lottery looks like now, and how many tickets someone has in it. */
    status(chat, ids = []) {
      const round = roundOf(chat)
      return { pot: round.pot, tickets: round.tickets.reduce((sum, { count }) => sum + count, 0), people: round.tickets.length, mine: holder(round, ids)?.count ?? 0 }
    },
    /** Buys tickets, or says why not: { error: 'max' | 'poor', left } or { bought, mine, pot, balance }. */
    buy(chat, ids, name, count) {
      const round = roundOf(chat), entry = holder(round, ids), mine = entry?.count ?? 0
      if (mine + count > MOST_TICKETS) return { error: 'max', left: MOST_TICKETS - mine }
      if (coins.balance(chat, ids) < count * TICKET) return { error: 'poor', left: Math.floor(coins.balance(chat, ids) / TICKET) }
      const balance = coins.add(chat, ids, -count * TICKET)
      if (entry) Object.assign(entry, { count: mine + count, name, ids: [...new Set([...entry.ids, ...ids])] })
      else round.tickets.push({ ids: [...ids], name, count })
      round.pot += count * TICKET
      store.save()
      return { bought: count, mine: mine + count, pot: round.pot, balance }
    },
    /** Lost coins that go into the pot instead of disappearing. */
    feed(chat, amount) {
      if (amount <= 0) return
      roundOf(chat).pot += amount
      store.save()
    },
    /** Groups whose draw is due: it's past the hour, nobody drew today yet, and someone bought a ticket. */
    due(now) {
      const time = new Date(now)
      if (time.getHours() < DRAW_HOUR) return []
      return Object.keys(data).filter(chat => data[chat].tickets.length && data[chat].drawnOn !== dayOf(now))
    },
    /** Draws today's winner, weighted by tickets: { winner, pot, tickets, balance }, or { refunded } when only one person played. */
    draw(chat, now) {
      const round = roundOf(chat), tickets = round.tickets.reduce((sum, { count }) => sum + count, 0)
      round.drawnOn = dayOf(now)
      if (round.tickets.length < 2) {
        const [alone] = round.tickets
        round.tickets = []
        if (!alone) { store.save(); return null }
        round.pot -= alone.count * TICKET
        coins.add(chat, alone.ids, alone.count * TICKET)
        store.save()
        return { refunded: alone, pot: round.pot }
      }
      let pick = random(tickets)
      const winner = round.tickets.find(({ count }) => (pick -= count) < 0)
      const pot = round.pot, balance = coins.add(chat, winner.ids, pot)
      Object.assign(round, { pot: 0, tickets: [] })
      store.save()
      return { winner, pot, tickets, balance }
    }
  }
}
