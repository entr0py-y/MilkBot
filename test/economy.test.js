import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { createCoins } from '../src/coins.js'
import { createDuels } from '../src/duel.js'
import { createLottery, DRAW_HOUR } from '../src/lottery.js'
import { playCommands } from '../src/play.js'
import { prizesFor } from '../src/race.js'
import { openStore } from '../src/store.js'
import { help, LINES } from '../src/voice.js'

const dir = mkdtempSync(path.join(tmpdir(), 'economy-test-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const A = ['a@lid'], B = ['b@lid'], C = ['c@lid']
const file = name => path.join(dir, `${Math.random()}-${name}.json`)

function setup({ rolls = [] } = {}) {
  const coins = createCoins(file('coins')), world = { time: new Date(2026, 11, 29, 12).getTime() }, sent = []
  const random = n => (rolls.length ? rolls.shift() : 0) % n
  const lottery = createLottery({ store: openStore(file('lottery')), coins, random, now: () => world.time }), duels = createDuels({ now: () => world.time })
  const run = async (name, args = '', { sender = A, targets = [], who = 'Asha' } = {}) => {
    sent.length = 0
    const send = async content => { sent.push(content) }
    await playCommands({
      request: { sender, targets, name: who }, args, chatId: 'g', send, say: text => send({ text }), activity: {}, coins, lottery, duels, random, now: () => world.time,
      chat: { isGroup: true, group: async () => ({ people: [A, B, C], isAdmin: () => false }) }
    })[name]()
    return sent.map(({ text }) => text).filter(Boolean).join('\n')
  }
  return { coins, lottery, duels, world, sent, run, has: ids => coins.balance('g', ids) }
}

test('/beg only helps the broke, once a day', async () => {
  const { coins, run, has, world } = setup()
  assert.equal(await run('beg'), LINES.begRich(1000))
  coins.add('g', A, -900)
  assert.match(await run('beg'), /\+?250 🪙[\s\S]*\*350\*/)
  coins.add('g', A, -350)
  assert.equal(await run('beg'), LINES.begDone)
  world.time += 24 * 60 * 60_000
  await run('beg')
  assert.equal(has(A), 250)
})

test('/duel: asked, answered, rolled, and the winner takes the stake', async () => {
  // The one who was asked rolls 2, the one who asked 5.
  const { run, has, sent, world } = setup({ rolls: [4, 1] })
  assert.equal(await run('duel'), LINES.duelHow)
  assert.equal(await run('duel', '@a 500', { targets: ['a@lid'] }), LINES.duelSelf)
  assert.equal(await run('duel', '@b 50', { targets: ['b@lid'] }), LINES.duelRange(100, 5000))
  assert.equal(await run('duel', '@b 2000', { targets: ['b@lid'] }), LINES.betTooMuch(1000))
  assert.match(await run('duel', '@b 600', { targets: ['b@lid'] }), /⚔️ @b, Asha wants to duel you for \*600\* 🪙/)
  assert.deepEqual(sent[0].mentions, ['b@lid'])
  assert.equal(await run('duel', '@c 200', { targets: ['c@lid'] }), LINES.duelWaiting)
  assert.equal(await run('duel', '@b 200', { sender: C, targets: ['b@lid'], who: 'Cy' }), LINES.duelBusy)
  assert.equal(await run('duel', 'yes', { sender: C }), LINES.duelNone)
  const result = await run('duel', 'yes', { sender: B, who: 'Bo' })
  assert.match(result, /@a \*5\* · @b \*2\*\n@a wins \*600\* 🪙\n> @a has 1600, @b has 400/)
  assert.deepEqual([has(A), has(B)], [1600, 400])
  // Saying no, taking it back, and a challenge that ran out of time.
  await run('duel', '@b 100', { targets: ['b@lid'] })
  assert.match(await run('duel', 'no', { sender: B }), /they said no/)
  await run('duel', '@b 100', { targets: ['b@lid'] })
  assert.equal(await run('duel', 'cancel'), LINES.duelWithdrawn)
  await run('duel', '@b 100', { targets: ['b@lid'] })
  world.time += 3 * 60_000
  assert.equal(await run('duel', 'yes', { sender: B }), LINES.duelNone)
  assert.deepEqual([has(A), has(B)], [1600, 400])
})

test('a duel is off when the one who asked spent the coins meanwhile', async () => {
  const { run, coins, has } = setup({ rolls: [0, 5] })
  await run('duel', '@b 800', { targets: ['b@lid'] })
  coins.add('g', A, -500)
  assert.equal(await run('duel', 'yes', { sender: B }), LINES.duelGone('Asha'))
  assert.deepEqual([has(A), has(B)], [500, 1000])
})

test('the weekly lottery sells up to 5 tickets a day and draws winners by tickets on sunday', async () => {
  // The fourth ticket of five wins: Asha has 1, Bo has 3.
  const { run, lottery, has, world } = setup({ rolls: [3] })
  assert.match(await run('lottery'), /WEEKLY LOTTERY\*\npot: \*0\* 🪙\nyou have \*0\* tickets this week/)
  assert.match(await run('ticket'), /\+1 ticket, you have 1 this week\npot is \*200\* 🪙, drawn sunday[\s\S]*\*800\* left/)
  assert.equal(await run('ticket', 'lots'), LINES.ticketHow(5))
  assert.equal(await run('ticket', '5'), LINES.ticketMax(5, 4))
  await run('ticket', '3', { sender: B, who: 'Bo' })
  await run('lottery', 'buy 1', { sender: C, who: 'Cy' })
  assert.match(await run('lottery'), /pot: \*1000\* 🪙, 5 tickets from 3 people\nyou have \*1\* ticket this week/)
  assert.deepEqual([has(A), has(B), has(C)], [800, 400, 800])
  // The limit is per day: the next day there are 5 more.
  assert.equal(await run('ticket', '5', { sender: B }), LINES.ticketMax(5, 2))
  world.time += 24 * 60 * 60_000
  await run('ticket', '1', { sender: C, who: 'Cy' })
  assert.equal(lottery.status('g', C).mine, 2)
  // Only sunday night draws. Tuesday 29 Dec at night doesn't, Sunday 3 Jan at noon doesn't, Sunday at 10 pm does.
  const tuesday = new Date(2026, 11, 29, DRAW_HOUR, 1).getTime(), sundayNoon = new Date(2027, 0, 3, 12).getTime(), night = new Date(2027, 0, 3, DRAW_HOUR, 1).getTime()
  assert.deepEqual([lottery.due(tuesday), lottery.due(sundayNoon)], [[], []])
  assert.deepEqual(lottery.due(night), ['g'])
  const won = lottery.draw('g', night)
  assert.deepEqual(won.winners.map(({ name, prize }) => [name, prize]), [['Bo', 720], ['Asha', 300], ['Cy', 180]])
  assert.deepEqual([won.pot, won.tickets, has(A), has(B), has(C)], [1200, 6, 1100, 1120, 780])
  assert.deepEqual(lottery.due(night + 60_000), [])
  assert.deepEqual(lottery.status('g'), { pot: 0, tickets: 0, people: 0, mine: 0 })
  assert.match(LINES.lotteryWon({ winners: [{ who: '@b', prize: 700, count: 3 }, { who: '@a', prize: 300, count: 2 }], pot: 1000, tickets: 5 }), /🥇 @b wins \*700\* 🪙 with 3\n🥈 @a wins \*300\*/)
})

test('lost bets feed the lottery, and someone alone in it gets their tickets back', async () => {
  // A roll of 99 loses the bet.
  const { run, lottery, has } = setup({ rolls: [99] })
  const said = await run('bet', '500 up')
  assert.match(said, /it went \*down\*[\s\S]*\n> 125 🪙 of it went into the lottery pot$/)
  assert.equal(lottery.status('g').pot, 125)
  await run('ticket', '2')
  assert.equal(has(A), 100)
  const night = new Date(2027, 0, 3, DRAW_HOUR, 5).getTime(), result = lottery.draw('g', night)
  assert.deepEqual([result.refunded.name, result.pot], ['Asha', 125])
  assert.equal(has(A), 500)
  // The lost coins wait for next week's draw.
  assert.equal(lottery.status('g').pot, 125)
})

test('races pay more with more players, up to double', () => {
  assert.deepEqual(prizesFor(1), { prizes: [1350, 900, 450], tookPart: 300 })
  assert.deepEqual(prizesFor(2), { prizes: [1350, 900, 450], tookPart: 300 })
  assert.deepEqual(prizesFor(4), { prizes: [1900, 1250, 650], tookPart: 400 })
  assert.deepEqual(prizesFor(12), { prizes: [2700, 1800, 900], tookPart: 600 })
  // A shorter race pays less.
  assert.deepEqual(prizesFor(2, 10), { prizes: [900, 600, 300], tookPart: 200 })
  assert.deepEqual(prizesFor(12, 10), { prizes: [1800, 1200, 600], tookPart: 400 })
})

test('the new coin commands have help pages that fit a phone', () => {
  for (const topic of ['duel', 'lottery', 'ticket']) {
    const page = help(false, topic)
    assert.match(page, /^\*(?:⚔️ DUEL|🎟️ LOTTERY)\*/)
    for (const line of page.split('\n')) assert.ok(line.replace(/[`*]/g, '').length <= 48, line)
  }
  assert.match(help(false, 'coins'), /\/duel[\s\S]*\/ticket[\s\S]*\/beg/)
})
