import { matchResult, upcomingMatches } from './football.js'
import { tag } from './fun.js'
import { potShare } from './lottery.js'
import { LOST } from './money.js'
import { LINES } from './voice.js'

const MINUTE = 60_000
/** The list of matches is asked for again after this long. */
const FRESH = 5 * MINUTE
/** No match is over sooner than this after kickoff, so there's no point asking. */
const PLAYING = 105 * MINUTE
/** A match with no result this long after kickoff is taken as called off. */
const GIVEN_UP = 3 * 24 * 60 * MINUTE

/** What a stake pays back when it wins, the stake included. */
export const paysOf = (stake, odds) => Math.floor(stake * Math.round(odds * 100) / 100)

/**
 * Bets on real football matches. The stake is taken when the bet is made, at the price shown then, and a result pays it back times that price.
 * One bet per person per match, whichever group it was made in. A quarter of a lost stake goes into that group's lottery.
 */
export function createMatchBets({ store, coins, lottery = null, mark = () => {}, fixtures = upcomingMatches, result = matchResult, now = Date.now }) {
  const data = store.data
  data.bets ??= []
  const same = (one, other) => one.some(id => other.includes(id))
  let listed = [], listedAt = -Infinity, settling = false

  return {
    /** The matches that can still be bet on, soonest first. Throws when the website doesn't answer and there's no recent list. */
    async matches() {
      if (now() - listedAt > FRESH) {
        listed = await fixtures({ now })
        listedAt = now()
      }
      return listed.filter(match => match.at > now())
    },
    /** Someone's bets that are still waiting for a result. */
    of: ids => data.bets.filter(bet => same(bet.ids, ids)).sort((a, b) => a.at - b.at),
    /** Takes the stake, or says why not: { error: 'closed' | 'had' | 'poor' } or { bet, balance }. */
    place(chat, ids, name, match, pick, stake) {
      if (match.at <= now()) return { error: 'closed' }
      const had = data.bets.find(bet => bet.match === match.id && same(bet.ids, ids))
      if (had) return { error: 'had', bet: had }
      if (coins.balance(chat, ids) < stake) return { error: 'poor' }
      const balance = coins.add(chat, ids, -stake, 'match bet')
      const bet = { chat, ids: [...ids], name, match: match.id, home: match.home.name, away: match.away.name, at: match.at, pick, stake, odds: match.odds[pick] }
      data.bets.push(bet)
      store.save()
      return { bet, balance }
    },
    /**
     * Pays out every match that has a result by now. Returns one report per group and match,
     * as { chat, home, away, score, isVoid, won, lost, toPot }, where `won` and `lost` are bets.
     */
    async settle() {
      if (settling) return []
      settling = true
      try {
        const reports = []
        for (const id of new Set(data.bets.filter(bet => bet.at + PLAYING <= now()).map(bet => bet.match))) {
          // One match that can't be read shouldn't keep the others waiting.
          let ended = await result(id).catch(error => { console.error('Could not get a result:', error.message); return null })
          const bets = data.bets.filter(bet => bet.match === id)
          if (!ended && now() - bets[0].at > GIVEN_UP) ended = { result: 'void' }
          if (!ended) continue
          // Gone from the list before anyone is paid, so nothing is paid twice.
          data.bets = data.bets.filter(bet => bet.match !== id)
          store.save()
          const isVoid = ended.result === 'void'
          for (const chat of new Set(bets.map(bet => bet.chat))) {
            const report = { chat, home: bets[0].home, away: bets[0].away, score: ended.score, isVoid, won: [], lost: [], toPot: 0 }
            for (const bet of bets.filter(bet => bet.chat === chat)) {
              if (isVoid || bet.pick === ended.result) {
                const pays = isVoid ? bet.stake : paysOf(bet.stake, bet.odds)
                coins.add(chat, bet.ids, pays, isVoid ? 'match called off' : 'match bet won')
                report.won.push({ ...bet, pays })
              } else {
                report.lost.push(bet)
                mark(chat, bet.ids, bet.name, LOST, bet.stake)
                report.toPot += lottery ? potShare(bet.stake) : 0
              }
              if (!isVoid) mark(chat, bet.ids, bet.name, bet.pick === ended.result ? 'betsWon' : 'betsLost')
            }
            lottery?.feed(chat, report.toPot)
            reports.push(report)
          }
        }
        return reports
      } finally {
        settling = false
      }
    }
  }
}

/** What the group hears about one finished match, as a message. */
export function resultMessage({ home, away, score, isVoid, won, lost, toPot }) {
  const mentions = [...won, ...lost].map(({ ids }) => ids[0])
  const lines = isVoid
    ? [LINES.matchOff(home, away), ...won.map(({ ids, pays }) => LINES.matchBack(tag(ids[0]), pays))]
    : [LINES.matchOver(home, score, away), ...won.map(({ ids, pays }) => LINES.matchWinner(tag(ids[0]), pays)), ...lost.map(({ ids, stake }) => LINES.matchLoser(tag(ids[0]), stake)), ...(toPot ? [LINES.betToPot(toPot)] : [])]
  return { text: lines.join('\n'), mentions }
}
