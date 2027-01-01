import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { createCoins } from '../src/coins.js'
import { createDice } from '../src/dice.js'
import { playCommands } from '../src/play.js'
import { giveDayBack } from '../src/tenfold.js'
import { LINES } from '../src/voice.js'

const root = mkdtempSync(path.join(tmpdir(), 'day-back-'))
after(() => rmSync(root, { recursive: true, force: true }))
const A = ['a@lid'], B = ['b@lid'], C = ['c@lid'], NOON = new Date(2027, 0, 1, 12).getTime(), DAY = 86_400_000

function setup(everyone) {
  const dir = mkdtempSync(path.join(root, 'd-')), world = { time: NOON }, now = () => world.time
  writeFileSync(path.join(dir, 'coins.json'), JSON.stringify({ everyone }))
  // Like the bot does when it starts.
  const start = () => { const coins = createCoins(path.join(dir, 'coins.json'), { now }); return { coins, people: giveDayBack({ coins, dir }), dice: createDice({ coins, now, random: () => 2, later: () => null }) } }
  const daily = async (coins, sender) => {
    const sent = []
    await playCommands({ request: { sender, targets: [], name: 'x' }, args: '', chatId: 'g', say: async text => { sent.push(text) }, send: async () => {}, activity: {}, coins, now, chat: { isGroup: true, group: async () => ({ people: [A, B, C], isAdmin: () => false }) } }).daily()
    return sent.join('\n')
  }
  return { world, start, daily }
}

test('the day everything grew, /daily and /dice work once more, and the streak stays right', async () => {
  const { world, start, daily } = setup([
    { ids: A, coins: 1000, daily: '2027-01-01', streak: 4, diceDay: '2027-01-01', games: { day: '2027-01-01', count: 3, keys: [] } },
    { ids: B, coins: 1000, daily: '2027-01-01', streak: 4 }, { ids: C, coins: 1000, daily: '2026-12-31', streak: 2 }
  ])
  const { coins, people, dice } = start()
  assert.equal(people, 2)
  assert.equal(await daily(coins, A), LINES.daily(1600, 4, 2600))
  assert.equal(await daily(coins, A), LINES.dailyDone)
  // All three paid games were used, and the one the dice took is back, so this one pays too.
  assert.doesNotMatch(dice.start('g', A, 'Asha'), new RegExp(LINES.diceNoCoins.slice(2, 20)))
  dice.move('g', A, 'bank')
  assert.equal(coins.balance('g', A), 2900)
  assert.equal(dice.start('g', A, 'Asha'), LINES.diceDone)
  // Whoever hadn't been yet gets theirs as always, and only once.
  assert.equal(await daily(coins, C), LINES.daily(1400, 3, 2400))
  assert.equal(await daily(coins, C), LINES.dailyDone)
  // Starting again gives nothing back.
  const next = start()
  assert.equal(next.people, 0)
  assert.equal(await daily(next.coins, A), LINES.dailyDone)
  assert.equal(next.dice.start('g', A, 'Asha'), LINES.diceDone)
  // Someone who didn't take it twice keeps their streak.
  world.time += DAY
  assert.equal(await daily(next.coins, B), LINES.daily(1800, 5, 2800))
  assert.equal(await daily(next.coins, A), LINES.daily(1800, 5, 4700))
})
