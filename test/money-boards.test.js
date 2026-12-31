import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { createCoins } from '../src/coins.js'
import { readCommand, runCommand } from '../src/commands.js'
import { GIVEN, STOLEN, countOldMoves } from '../src/money.js'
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
  for (const ids of [A, B]) coins.add('g', ids, 400)
  world.time += 2 * DAY
  await playCommands({
    request: { sender: A, targets: C, name: 'Asha' }, args: '@c 300', chatId: 'g', say: async text => { sent.push(text) }, send: async content => { sent.push(content.text); return { key: { id: 'm1' } } },
    chat: { isGroup: true, group: async () => ({ people: [A, B, C], isAdmin: () => false }) }, activity: { nameOf: (_, ids) => names[ids[0][0]] }, coins, now: () => world.time,
    mark: (chat, ids, name, what, amount) => marks.push([ids[0], what, amount ?? 1])
  }).give()
  assert.deepEqual(marks, [['a@lid', GIVEN, 300]])
  assert.equal(coins.balance('g', A), 200)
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
