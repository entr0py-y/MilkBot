import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { createBackup, restoreBackup } from '../src/backup.js'
import { createCoins } from '../src/coins.js'
import { growSavings, SCALE } from '../src/tenfold.js'

const root = mkdtempSync(path.join(tmpdir(), 'tenfold-'))
after(() => rmSync(root, { recursive: true, force: true }))
const OLD = {
  'coins.json': { everyone: [{ ids: ['a@lid'], coins: 1826, since: 5, streak: 4, robbed: 77, shield: 99, crowbar: 2, loan: { owes: 120, due: 9, chat: 'g' }, trust: 2, games: { day: 'x', count: 2 }, log: [{ at: 3, amount: -40, balance: 1826, why: 'gave to Bo' }] }, { ids: ['b@lid'], coins: 0 }] },
  'stones.json': { everyone: [{ ids: ['a@lid'], name: 'Asha', counts: { gave: 40, stole: 7, messages: 100, betsWon: 9 }, have: { Copper: 'yes' } }] },
  'lottery.json': { g: { pot: 40551, tickets: [{ ids: ['a@lid'], count: 3 }] }, h: { pot: 0, tickets: [] } },
  'matchbets.json': { bets: [{ ids: ['a@lid'], stake: 50, odds: 2.1, at: 4 }] },
  'bounties.json': { list: [{ on: ['a@lid'], by: ['b@lid'], amount: 20, until: 8 }] },
  'taboo.json': { games: { g: { word: ['ok'], fine: 25, until: 8 } }, had: { g: ['ok'] } },
  'roulette.json': { held: [{ chat: 'g', ids: ['a@lid'], amount: 30 }] },
  // The bot's own note about a crash can be in this file instead.
  'crash.json': { at: 5, message: 'boom' }
}
const fresh = (files = OLD) => { const dir = mkdtempSync(path.join(root, 'd-')); for (const [name, data] of Object.entries(files)) writeFileSync(path.join(dir, name), JSON.stringify(data)); return dir }
const read = (dir, name) => JSON.parse(readFileSync(path.join(dir, name), 'utf8'))

/** Every number that differs between two things, as [where, before, after]. */
function changes(before, after, where = '') {
  if (typeof before === 'object' && before) return Object.keys({ ...before, ...after }).flatMap(key => changes(before[key], after?.[key], `${where}.${key}`))
  return before === after ? [] : [[where, before, after]]
}

test('everything saved in coins grows ten times, once, and nothing else changes', () => {
  const dir = fresh()
  assert.equal(growSavings(dir), true)
  const grown = Object.keys(OLD).flatMap(name => changes(OLD[name], read(dir, name), name))
  assert.deepEqual(grown, [
    ['coins.json.everyone.0.coins', 1826, 18260], ['coins.json.everyone.0.loan.owes', 120, 1200], ['coins.json.everyone.0.log.0.amount', -40, -400], ['coins.json.everyone.0.log.0.balance', 1826, 18260],
    ['stones.json.everyone.0.counts.gave', 40, 400], ['stones.json.everyone.0.counts.stole', 7, 70], ['lottery.json.g.pot', 40551, 405510], ['matchbets.json.bets.0.stake', 50, 500],
    ['bounties.json.list.0.amount', 20, 200], ['taboo.json.games.g.fine', 25, 250], ['roulette.json.held.0.amount', 30, 300]
  ])
  const now = readFileSync(path.join(dir, 'coins.json'), 'utf8')
  assert.equal(growSavings(dir), false)
  assert.equal(readFileSync(path.join(dir, 'coins.json'), 'utf8'), now)
  assert.deepEqual(read(dir, 'before-tenfold/coins.json'), OLD['coins.json'])
  assert.equal(createCoins(path.join(dir, 'coins.json')).balance('g', ['a@lid']), 18260)
})

test('being cut short anywhere never multiplies twice', () => {
  // Before the new files were all there: it starts over from the old ones.
  const early = fresh()
  writeFileSync(path.join(early, 'coins.json.x10'), '{"everyone":[{"ids":["a@li')
  growSavings(early)
  assert.equal(read(early, 'coins.json').everyone[0].coins, 18260)
  // In the middle of swapping: coins are done, the lottery isn't.
  const late = fresh({ ...OLD, 'coins.json': { everyone: [{ ids: ['a@lid'], coins: 18260 }] } })
  writeFileSync(path.join(late, 'lottery.json.x10'), '{"g":{"pot":405510,"tickets":[]}}')
  writeFileSync(path.join(late, 'tenfold-ready'), '')
  growSavings(late)
  assert.deepEqual([read(late, 'coins.json').everyone[0].coins, read(late, 'lottery.json').g.pot], [18260, 405510])
  assert.deepEqual(readdirSync(late).filter(name => /x10|ready/.test(name)), [])
})

test('a new bot and one with a damaged file start normally', () => {
  const empty = path.join(root, 'new')
  assert.equal(growSavings(empty), true)
  assert.equal(createCoins(path.join(empty, 'coins.json')).balance('g', ['a@lid']), 1000)
  const broken = fresh()
  writeFileSync(path.join(broken, 'coins.json'), '{"every')
  growSavings(broken)
  assert.equal(read(broken, 'lottery.json').g.pot, 405510)
})

test('backups from before grow when they come back, newer ones do not', () => {
  const state = { groups: [], users: [] }, old = JSON.stringify({ made: '2026-12-31', state, coins: OLD['coins.json'] })
  // On a new phone, where the bot hasn't started yet. Its first start must not multiply again.
  const dir = path.join(root, 'phone')
  mkdirSync(dir)
  writeFileSync(path.join(dir, 'restore.json'), old)
  restoreBackup(path.join(dir, 'restore.json'), dir)
  growSavings(dir)
  assert.equal(read(dir, 'coins.json').everyone[0].coins, 18260)
  writeFileSync(path.join(dir, 'state.json'), JSON.stringify(state))
  const { content, name } = createBackup({ data: dir }).make()
  assert.equal(JSON.parse(content).scale, SCALE)
  restoreBackup(path.join(dir, 'backups', name), dir)
  assert.equal(read(dir, 'coins.json').everyone[0].coins, 18260)
  // A damaged wallet file falls back to yesterday's copy, from before.
  const hurt = fresh({ 'coins.json': {} })
  growSavings(hurt)
  mkdirSync(path.join(hurt, 'backups'))
  writeFileSync(path.join(hurt, 'backups', 'backup-2026-12-31.json'), old)
  writeFileSync(path.join(hurt, 'coins.json'), '{"every')
  assert.equal(createCoins(path.join(hurt, 'coins.json')).balance('g', ['a@lid']), 18260)
  assert.equal(existsSync(path.join(hurt, 'coins.json.broken')), true)
})
