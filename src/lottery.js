import { randomInt } from 'node:crypto'
import { dayOf } from './activity.js'

export const TICKET = 200
export const MOST_TICKETS = 5
/** How much of a lost bet goes into the pot. The games only keep a few percent, so a bigger share makes coins out of nothing faster. */
export const potShare = lost => Math.floor(lost / 4)
/** How the pot is split between the winners, first first, in percent. Fewer people means fewer winners. */
const SHARES = { 2: [70, 30], 3: [60, 25, 15], 4: [50, 25, 15, 10], 5: [40, 25, 15, 12, 8] }
/** The draw is on Sunday evening, in the phone's time. */
export const DRAW_DAY = 0, DRAW_HOUR = 22

/** When the next draw is, in the phone's time. */
export function nextDraw(at) {
  const next = new Date(at)
  next.setHours(DRAW_HOUR, 0, 0, 0)
  next.setDate(next.getDate() + (DRAW_DAY - next.getDay() + 7) % 7)
  if (next.getTime() <= at) next.setDate(next.getDate() + 7)
  return next.getTime()
}

/**
 * A lottery in every group, drawn once a week. Tickets go into the pot, up to a few a day each, and so does a quarter of what people lose on bets there.
 * Up to three people win, the first one the most. It takes two people with tickets to draw: alone, the ticket money goes back and the rest of the pot waits for next week.
 */
export function createLottery({ store, coins, random = randomInt, now = Date.now }) {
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
    /** Every group's lottery together, without saying which group is which. */
    overview() {
      const rounds = Object.values(data)
      return { pot: rounds.reduce((sum, { pot }) => sum + pot, 0), biggest: Math.max(0, ...rounds.map(({ pot }) => pot)), tickets: rounds.reduce((sum, { tickets }) => sum + tickets.reduce((all, { count }) => all + count, 0), 0), people: rounds.reduce((sum, { tickets }) => sum + tickets.length, 0) }
    },
    /** Buys tickets, or says why not: { error: 'max' | 'poor', left } or { bought, mine, pot, balance }. The limit is per day, the tickets count all week. */
    buy(chat, ids, name, count) {
      const round = roundOf(chat), entry = holder(round, ids), mine = entry?.count ?? 0, today = dayOf(now())
      const boughtToday = entry?.day === today ? entry.today : 0
      if (boughtToday + count > MOST_TICKETS) return { error: 'max', left: MOST_TICKETS - boughtToday }
      if (coins.balance(chat, ids) < count * TICKET) return { error: 'poor', left: Math.floor(coins.balance(chat, ids) / TICKET) }
      const balance = coins.add(chat, ids, -count * TICKET, 'lottery tickets')
      if (entry) Object.assign(entry, { count: mine + count, name, ids: [...new Set([...entry.ids, ...ids])], day: today, today: boughtToday + count })
      else round.tickets.push({ ids: [...ids], name, count, day: today, today: count })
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
    /** Groups whose draw is due: it's Sunday past the hour, nobody drew today yet, and someone bought a ticket. */
    due(at) {
      const time = new Date(at)
      if (time.getDay() !== DRAW_DAY || time.getHours() < DRAW_HOUR) return []
      return Object.keys(data).filter(chat => data[chat].tickets.length && data[chat].drawnOn !== dayOf(at))
    },
    /** Draws this week's winners, weighted by tickets: { winners, pot, tickets }, the first one first, or { refunded } when only one person played. */
    draw(chat, now) {
      const round = roundOf(chat), tickets = round.tickets.reduce((sum, { count }) => sum + count, 0)
      round.drawnOn = dayOf(now)
      if (round.tickets.length < 2) {
        const [alone] = round.tickets
        round.tickets = []
        if (!alone) { store.save(); return null }
        round.pot -= alone.count * TICKET
        coins.add(chat, alone.ids, alone.count * TICKET, 'lottery refund')
        store.save()
        return { refunded: alone, pot: round.pot }
      }
      // One after the other out of whoever is left, so nobody wins twice.
      const left = [...round.tickets], drawn = [], shares = SHARES[Math.min(5, left.length)]
      while (drawn.length < shares.length) {
        let pick = random(left.reduce((sum, { count }) => sum + count, 0))
        drawn.push(...left.splice(left.findIndex(({ count }) => (pick -= count) < 0), 1))
      }
      const pot = round.pot, prizes = shares.map(share => Math.floor(pot * share / 100))
      // What doesn't divide goes to the first one.
      prizes[0] += pot - prizes.reduce((sum, prize) => sum + prize, 0)
      const winners = drawn.map((entry, place) => ({ ...entry, prize: prizes[place], balance: coins.add(chat, entry.ids, prizes[place], 'lottery win') }))
      Object.assign(round, { pot: 0, tickets: [] })
      store.save()
      return { winners, pot, tickets }
    }
  }
}
