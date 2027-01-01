import { existsSync, writeFileSync } from 'node:fs'

/**
 * Coins given, robbed, and lost in games, as one running total per person (`/lb givers`, `/lb thieves`, `/lb losers`). Old moves count too, as far as the
 * coin logs still hold them. Lost means what a bet, crash, match, roulette, horse race or duel took, and what was won isn't taken off.
 */
export const GIVEN = 'gave', STOLEN = 'stole', LOST = 'lostCoins'

/**
 * Turns what the coin logs still hold into totals, once. A give or a rob from before the totals existed is only counted if its
 * log line is still there; the logs keep the newest 150 changes per person, so older ones are gone.
 * Returns how many people got a total.
 */
export function countOldMoves({ coins, stones, marker }) {
  if (existsSync(marker)) return 0
  const rows = []
  for (const { ids, log = [] } of coins.logs()) {
    let gave = 0, stole = 0
    for (const { amount, why = '' } of log) {
      if (amount < 0 && why.startsWith('gave to ')) gave -= amount
      else if (amount > 0 && why.startsWith('robbed ') && !why.startsWith('robbed by ')) stole += amount
    }
    const name = stones.nameOf(ids)
    if (gave) rows.push({ ids, name, what: GIVEN, amount: gave })
    if (stole) rows.push({ ids, name, what: STOLEN, amount: stole })
  }
  stones.addTotals(rows)
  writeFileSync(marker, new Date().toISOString())
  return new Set(rows.map(({ ids }) => ids[0])).size
}

/** What a log calls putting coins into a game, and getting them back or winning with them. */
const STAKES = {
  'crash stake': { won: 'crash cash-out', back: 'crash refund' }, 'roulette stake': { won: 'roulette won', back: 'roulette refund' },
  'horse race stake': { won: 'horse race won', back: 'horse race refund' }, 'match bet': { back: 'match called off' }
}

/** What someone lost in games according to their coin log. A game that was lost has no line of its own, only a stake that nothing came back for. `waiting` is what's still in matches without a result. */
export function lossesIn(log, waiting = 0) {
  const open = Object.fromEntries(Object.keys(STAKES).map(stake => [stake, []]))
  let lost = 0
  const close = (stake, fits) => { const at = open[stake].findLastIndex(fits); return at < 0 ? 0 : open[stake].splice(at, 1)[0] }
  // Several matches can be open at once, and the log doesn't say which one paid. The biggest stake it can have been never counts too much as lost.
  const closeMatch = pays => close('match bet', put => put === Math.max(...open['match bet'].filter(put => put <= pays)))
  for (const { amount, why = '' } of log) {
    if (why === 'bet lost' || why.startsWith('duel lost to ')) lost -= amount
    else if (open[why]) open[why].push(-amount)
    // Running away gives half back, which may have been rounded.
    else if (why === 'roulette ran away') lost += Math.max(0, close('roulette stake', stake => Math.abs(stake / 2 - amount) <= 5) - amount)
    else if (why === 'parachute') { if (open['crash stake'].length) lost -= amount }
    else if (why === 'match bet won') closeMatch(amount)
    else for (const [stake, { won, back }] of Object.entries(STAKES)) {
      if (why === won) close(stake, put => put <= amount)
      else if (why === back) close(stake, put => put === amount)
    }
  }
  return Math.max(0, lost + Object.values(open).flat().reduce((sum, put) => sum + put, 0) - waiting)
}

/** Counts the losses the coin logs still hold, once. Games that were going when the bot stopped have to be refunded before. */
export function countOldLosses({ coins, stones, marker, waiting = () => 0 }) {
  if (existsSync(marker)) return 0
  const rows = coins.logs().map(({ ids, log }) => ({ ids, name: stones.nameOf(ids), what: LOST, amount: lossesIn(log, waiting(ids)) })).filter(({ amount }) => amount)
  stones.addTotals(rows)
  writeFileSync(marker, new Date().toISOString())
  return rows.length
}
