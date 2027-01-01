import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { createCoins } from '../src/coins.js'
import { readCommand, runCommand } from '../src/commands.js'
import { createDuels } from '../src/duel.js'
import { GIVEN, LOST, STOLEN, countOldLosses, countOldMoves, lossesIn } from '../src/money.js'
import { playCommands } from '../src/play.js'
import { createStones } from '../src/stones.js'
import { openStore } from '../src/store.js'
import { LINES } from '../src/voice.js'

const dir = mkdtempSync(path.join(tmpdir(), 'money-boards-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const A = ['a@lid', '1@s.whatsapp.net'], B = ['b@lid'], C = ['c@lid'], DAY = 24 * 60 * 60_000
const names = { a: 'Asha', b: 'Bo', c: 'Cy' }
const file = name => path.join(dir, `${Math.random()}-${name}.json`)

test('/give adds the coins given to a running total', async () => {
  const world = { time: new Date(2026, 11, 30, 12).getTime() }, marks = [], sent = []
  const coins = createCoins(file('coins'), { now: () => world.time })
  for (const ids of [A, B]) coins.add('g', ids, 4000)
  world.time += 2 * DAY
  await playCommands({
    request: { sender: A, targets: C, name: 'Asha' }, args: '@c 3000', chatId: 'g', say: async text => { sent.push(text) }, send: async content => { sent.push(content.text); return { key: { id: 'm1' } } },
    chat: { isGroup: true, group: async () => ({ people: [A, B, C], isAdmin: () => false }) }, activity: { nameOf: (_, ids) => names[ids[0][0]] }, coins, now: () => world.time,
    mark: (chat, ids, name, what, amount) => marks.push([ids[0], what, amount ?? 1])
  }).give()
  assert.deepEqual(marks, [['a@lid', GIVEN, 3000]])
  assert.equal(coins.balance('g', A), 2000)
})

test('old gives and robs still in the coin logs are counted once, and only those', () => {
  const coins = createCoins(file('coins'), { now: () => Date.parse('2026-12-30T10:00:00Z') })
  const stones = createStones({ store: openStore(file('stones')), today: () => '2026-12-30' })
  const marker = file('marker')
  coins.pass('g', A, B, 40, '2026-12-30', { out: 'gave to Bo', in: 'got from Asha' })
  coins.add('g', A, 25, 'robbed Bo')
  coins.add('g', B, -25, 'robbed by Asha')
  // A failed rob pays the victim, and isn't a theft.
  coins.add('g', C, -10, 'failed rob, paid Bo')
  assert.equal(countOldMoves({ coins, stones, marker }), 1)
  assert.deepEqual(stones.countRanking(GIVEN).map(({ count }) => count), [40])
  assert.deepEqual(stones.countRanking(STOLEN).map(({ count }) => count), [25])
  // Asking again, or after a restart, adds nothing.
  assert.equal(countOldMoves({ coins, stones, marker }), 0)
  assert.equal(existsSync(marker), true)
  assert.deepEqual(stones.countRanking(GIVEN).map(({ count }) => count), [40])
  // Later gives add on top of the total.
  stones.mark('g', A, 'Asha', GIVEN, 5)
  assert.deepEqual(stones.countRanking(GIVEN).map(({ count }) => count), [45])
})

test('/lb givers and /lb thieves rank everyone in every group', async () => {
  const stones = createStones({ store: openStore(file('stones')), today: () => '2026-12-30' })
  stones.addTotals([{ ids: A, name: 'Asha', what: GIVEN, amount: 40 }, { ids: A, name: 'Asha', what: STOLEN, amount: 25 }, { ids: B, name: 'Bo', what: GIVEN, amount: 100 }, { ids: C, name: 'Cy', what: STOLEN, amount: 70 }])
  const coins = createCoins(file('coins'))
  const run = async text => {
    const sent = []
    await runCommand({
      command: readCommand(text), request: { sender: A, name: 'Asha', quotedText: '', attachments: [], targets: [], quotedAuthor: [] }, chatId: 'g',
      send: async content => { sent.push(content) }, chat: { isGroup: true, group: async () => ({ people: [A, B, C], isAdmin: () => false }) },
      mode: { language: 'english' }, activity: { nameOf: () => '', ranking: () => [] }, coins, stones, people: { nameOf: () => '' }
    })
    return sent.map(({ text: said }) => said).join('\n')
  }
  const givers = await run('/lb givers'), thieves = await run('/lb thieves')
  assert.match(givers, /GIVERS\*\n🥇 Bo \*100\*\n🥈 Asha \*40\*/)
  assert.match(thieves, /THIEVES\*\n🥇 Cy \*70\*\n🥈 Asha \*25\*/)
  assert.doesNotMatch(thieves, /Bo/)
})

test('old losses are read from the coin logs: a stake that nothing came back for is lost', () => {
  const log = (...rows) => rows.map(([amount, why]) => ({ at: 1, amount, balance: 0, why }))
  assert.equal(lossesIn(log([-500, 'bet lost'], [500, 'bet won'], [-250, 'bet lost'], [-100, 'duel lost to Bo'], [300, 'duel won vs Bo'])), 850)
  // Out in time, back after a restart, crashed, and crashed with a parachute.
  assert.equal(lossesIn(log([-600, 'crash stake'], [720, 'crash cash-out'], [-400, 'crash stake'], [400, 'crash refund'], [-300, 'crash stake'], [-1000, 'crash stake'], [500, 'parachute'])), 800)
  assert.equal(lossesIn(log([-550, 'roulette stake'], [270, 'roulette ran away'], [-400, 'roulette stake'], [800, 'roulette won'], [-100, 'roulette stake'])), 380)
  assert.equal(lossesIn(log([-200, 'horse race stake'], [600, 'horse race won'], [-200, 'horse race stake'])), 200)
  // Two matches are over, one of them won, and one still has to be played.
  assert.equal(lossesIn(log([-300, 'match bet'], [-500, 'match bet'], [-50, 'match bet'], [630, 'match bet won']), 50), 300)
  // The start of a log that was cut off, and everything that isn't a game.
  assert.equal(lossesIn(log([720, 'crash cash-out'], [500, 'parachute'], [-200, 'lottery tickets'], [-90, 'gave to Bo'], [-80, 'robbed by Bo'], [-1500, 'bought shield'])), 0)
})

test('/lb losers adds up what bets took, old and new', async () => {
  const coins = createCoins(file('coins')), stones = createStones({ store: openStore(file('stones')), today: () => '2027-01-01' }), marker = file('marker')
  let time = Date.now()
  coins.add('g', B, -700, 'bet lost')
  assert.equal(countOldLosses({ coins, stones, marker }), 1)
  assert.equal(countOldLosses({ coins, stones, marker }), 0)
  const play = (args, roll) => playCommands({
    request: { sender: A, targets: [], name: 'Asha' }, args, chatId: 'g', say: async () => {}, send: async () => {}, chat: { isGroup: true, group: async () => ({ people: [A, B, C], isAdmin: () => false }) },
    activity: {}, coins, random: () => roll, now: () => time += 60_000, mark: (...about) => stones.mark(...about)
  }).bet()
  await play('500 up', 99)
  await play('400 up', 0)
  await play('300 up', 99)
  const sent = []
  await runCommand({
    command: readCommand('/lb losers'), request: { sender: A, name: 'Asha', quotedText: '', attachments: [], targets: [], quotedAuthor: [] }, chatId: 'g', send: async content => { sent.push(content.text) },
    chat: { isGroup: true, group: async () => ({ people: [A, B, C], isAdmin: () => false }) }, mode: { language: 'english' }, activity: { nameOf: () => '', ranking: () => [] }, coins, stones, people: { nameOf: () => 'Bo' }
  })
  assert.match(sent.join('\n'), /LOSERS\*\n🥇 Asha \*800\*\n🥈 .* \*700\*/)
  assert.deepEqual(stones.countsOf(A)[LOST], 800)
})

test('the loser of a duel lost the stake, and insurance makes a lost bet smaller', async () => {
  const coins = createCoins(file('coins')), duels = createDuels(), marks = [], rolls = [0, 5, 99]
  let time = Date.now()
  const play = (name, sender, args, targets = []) => playCommands({
    request: { sender, targets, name: names[sender[0][0]] }, args, chatId: 'g', say: async () => {}, send: async () => {}, chat: { isGroup: true, group: async () => ({ people: [A, B, C], isAdmin: () => false }) },
    activity: {}, coins, duels, random: () => rolls.shift(), now: () => time += 60_000, mark: (chat, ids, who, what, amount) => { if (what === LOST) marks.push([who, amount]) }
  })[name]()
  await play('duel', A, '@b 600', B)
  await play('duel', B, 'yes')
  coins.set('g', B, { insurance: 1 })
  await play('bet', B, '400 up')
  assert.deepEqual(marks, [['Asha', 600], ['Bo', 200]])
})
