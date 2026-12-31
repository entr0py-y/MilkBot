import { existsSync, writeFileSync } from 'node:fs'

/** Coins given and coins robbed, as one running total per person (`/lb givers`, `/lb thieves`). Old moves count too, as far as the coin logs still hold them. */
export const GIVEN = 'gave', STOLEN = 'stole'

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
