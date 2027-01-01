import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

/** On 1 January 2027 every price, prize and limit became ten times as big. What people already had grew with it, or their savings would have lost nine tenths of their worth. */
export const SCALE = 10

const times = amount => amount * SCALE
const scaled = (thing, ...names) => { for (const name of names) if (typeof thing?.[name] === 'number') thing[name] = times(thing[name]) }
const each = (list, act) => { if (Array.isArray(list)) list.forEach(act) }
/** Coins in a game that was still going when the bot stopped. */
const held = data => each(data.held, entry => scaled(entry, 'amount'))

/** How to find the coins in each file. Each one changes the data it's given. */
const FILES = {
  'coins.json': data => { for (const wallets of Object.values(data)) each(wallets, wallet => { scaled(wallet, 'coins'); scaled(wallet.loan, 'owes'); each(wallet.log, entry => scaled(entry, 'amount', 'balance')) }) },
  // Coins given and robbed (coins lost were only counted from then on). Everything else in there counts how often something happened.
  'stones.json': data => { for (const players of Object.values(data)) each(players, ({ counts }) => scaled(counts, 'gave', 'stole')) },
  'lottery.json': data => { for (const round of Object.values(data)) scaled(round, 'pot') },
  'matchbets.json': data => each(data.bets, bet => scaled(bet, 'stake')),
  'bounties.json': data => each(data.list, entry => scaled(entry, 'amount')),
  'taboo.json': data => { for (const game of Object.values(data.games ?? {})) scaled(game, 'fine') },
  'horse.json': held, 'roulette.json': held, 'crash.json': held
}

/** The same data with ten times the coins. A file without coins in it stays as it is. */
export function tenfold(name, data) {
  const copy = structuredClone(data)
  FILES[name]?.(copy)
  return copy
}

const DONE = 'tenfold', READY = 'tenfold-ready'

/**
 * Multiplies everything that's saved, once, before anything reads it. All new files are written next to the old ones first, and only then take their
 * place, so being cut short at any moment never leaves some coins multiplied twice and others not at all. The old files stay in data/before-tenfold.
 * Returns whether there was something to do.
 */
export function growSavings(dir) {
  const at = (...names) => path.join(dir, ...names), names = Object.keys(FILES)
  if (existsSync(at(DONE))) return false
  mkdirSync(dir, { recursive: true })
  if (!existsSync(at(READY))) {
    mkdirSync(at('before-tenfold'), { recursive: true, mode: 0o700 })
    for (const name of names) {
      rmSync(at(`${name}.x10`), { force: true })
      if (!existsSync(at(name))) continue
      let data
      // One that can't be read is replaced by its last backup when it's opened, and that one is multiplied there.
      try { data = JSON.parse(readFileSync(at(name), 'utf8')) } catch { continue }
      if (!data || typeof data !== 'object') continue
      copyFileSync(at(name), at('before-tenfold', name))
      writeFileSync(at(`${name}.x10`), JSON.stringify(tenfold(name, data)), { mode: 0o600 })
    }
    writeFileSync(at(READY), '')
  }
  // From here on it only goes forward: whatever hasn't taken its place yet does it now.
  for (const name of names) if (existsSync(at(`${name}.x10`))) renameSync(at(`${name}.x10`), at(name))
  writeFileSync(at(DONE), new Date().toISOString())
  rmSync(at(READY), { force: true })
  return true
}

/** The day everything grew. Whoever had their /daily and /dice before the update got the old, small ones, so they get them again. */
const GROWN_ON = '2027-01-01'

/** Gives that day back, once. On any later day it changes nothing anyone would notice. */
export function giveDayBack({ coins, dir }) {
  const marker = path.join(dir, 'day-given-back')
  if (existsSync(marker)) return 0
  const people = coins.again(GROWN_ON)
  writeFileSync(marker, new Date().toISOString())
  return people
}
