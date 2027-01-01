import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { createCoins } from '../src/coins.js'
import { createCrash } from '../src/crash.js'
import { playCommands } from '../src/play.js'
import { createRoulette } from '../src/roulette.js'
import { HOUR } from '../src/powers.js'
import { itemCommands } from '../src/items.js'
import { help, LINES } from '../src/voice.js'

const dir = mkdtempSync(path.join(tmpdir(), 'powers-test-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const A = ['a@lid'], B = ['b@lid']

function setup({ rich = 10000 } = {}) {
  const world = { time: new Date(2026, 11, 30, 12).getTime(), rolls: [] }, now = () => world.time
  const coins = createCoins(path.join(dir, `${Math.random()}.json`), { now })
  for (const ids of [A, B]) coins.add('g', ids, rich - 1000)
  const call = async (make, command, args, sender, targets) => {
    const sent = []
    const send = async content => { sent.push(content.caption ?? content.text ?? '') }
    await make({
      request: { sender, targets, name: 'Asha' }, args, chatId: 'g', send, say: text => send({ text }), coins, now, activity: {}, people: { lookOf: () => ({}), owns: () => false },
      random: n => (world.rolls.length ? world.rolls.shift() : 0) % n,
      chat: { isGroup: true, group: async () => ({ people: [A, B], isAdmin: () => false }) }
    })[command]()
    return sent.filter(Boolean).join('\n')
  }
  return {
    coins, world, has: ids => coins.balance('g', ids),
    shop: (wish, sender = A) => call(itemCommands, 'items', wish, sender, []),
    rob: (sender = A) => { world.time += HOUR; return call(playCommands, 'rob', '@x', sender, [(sender === A ? B : A)[0]]) },
    bet: (args, won) => { world.time += 60_000; world.rolls = [won ? 0 : 99]; return call(playCommands, 'bet', args, A, []) }
  }
}

test('/items lists power-ups and sells each only when it is used up', async () => {
  const { shop, has, world } = setup()
  assert.match(await shop(''), /\*1\.\* 🛡️ shield \*1500\*[\s\S]*\*8\.\* 🪂 parachute \*3000\*/)
  assert.match(await shop('1'), /bought 🛡️ \*shield\*, you have \*8500\*/)
  assert.match(await shop('shield'), /already have[\s\S]*8h 0m/)
  assert.match(await shop('lucky charm'), /\*4500\*/)
  assert.match(await shop(''), /🍀 lucky charm, 3 left/)
  assert.match(await shop('insurance', B), /bought ☂️ \*insurance\*, you have \*6000\*/)
  world.time += 9 * HOUR
  assert.match(await shop('shield'), /bought/)
  assert.equal(has(A), 3000)
  assert.match(await shop('charm'), /already/)
  assert.match(await shop('crowbar'), /bought/)
  assert.equal(await shop('mask'), LINES.slotsFull(3))
})

test('a charm adds half to 3 wins, never more than 250, one a day', async () => {
  const { shop, bet, has } = setup({ rich: 20000 })
  await shop('charm')
  assert.match(await bet('5000 up', true), /\+2500 🪙 from your charm, 2 left/)
  assert.equal(has(A), 23500)
  await bet('1000 up', true)
  assert.match(await bet('1000 up', true), /\+500 🪙 from your charm, 0 left/)
  assert.doesNotMatch(await bet('1000 up', true), /charm/)
  assert.equal(has(A), 27500)
  assert.equal(await shop('charm'), LINES.powerToday('lucky charm'))
})

test('insurance gives half of a lost bet back', async () => {
  const { shop, bet, has } = setup()
  await shop('insurance')
  assert.match(await bet('1000 up', false), /gave 500 🪙 back, 2 left/)
  assert.equal(has(A), 5500)
})

test('a shield stops robbing for 8 hours, and is gone when its owner robs', async () => {
  const { shop, rob, has, world, coins } = setup()
  await shop('shield', B)
  // The shield cost the victim coins, so they're topped up: nobody robs someone poorer than them.
  coins.add('g', B, 1500)
  assert.match(await rob(), /shield up/)
  assert.equal(has(A), 10000)
  assert.match(await rob(B), /shield is gone/)
  assert.doesNotMatch(await rob(), /shield up/)
  await shop('shield', B)
  coins.add('g', B, 1500)
  world.time += 8 * HOUR
  assert.doesNotMatch(await rob(), /shield up/)
})

test('crowbar, mask and dog change how a robbery goes', async () => {
  const bar = setup()
  await bar.shop('crowbar')
  // 70 works only with the crowbar, and takes 20% and more.
  bar.world.rolls = [70, 0]
  await bar.rob()
  assert.deepEqual([bar.has(A), bar.has(B)], [9000, 9000])
  for (const [wish, most] of [[null, 2000], ['crowbar', 3000]]) {
    const rich = setup({ rich: 100_000 })
    if (wish) await rich.shop(wish)
    const had = rich.has(B)
    rich.world.rolls = [0, 20]
    await rich.rob()
    assert.equal(had - rich.has(B), most)
  }
  const mask = setup()
  await mask.shop('mask')
  mask.world.rolls = [99, 0]
  assert.match(await mask.rob(), /pay nothing/)
  assert.deepEqual([mask.has(A), mask.has(B)], [8500, 10000])
  const dog = setup()
  await dog.shop('dog', B)
  // Topped up as well, so the robber isn't richer than the victim: 1200 more than the 10800 it was before.
  dog.coins.add('g', B, 1200)
  dog.world.rolls = [99, 0]
  assert.match(await dog.rob(), /paid double/)
  assert.deepEqual([dog.has(A), dog.has(B)], [8000, 12000])
})

const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }
/** A game whose timers are run by hand. */
function table(make, coins, random) {
  const said = [], timers = []
  const game = make({ store: { data: {}, save() {} }, coins, random, later: act => { timers.push(act); return {} }, say: async (_, { text }) => { said.push(text); return { key: { id: 'm' } } } })
  return { game, said, tick: async () => { timers.at(-1)(); await settle() } }
}

test('a vest takes one roulette bullet', async () => {
  const { shop, coins } = setup()
  await shop('vest')
  // Nobody changes seats, and the bullet is always in the first chamber.
  const { game, said, tick } = table(createRoulette, coins, n => n === 2 ? 1 : 0)
  game.open('g', A, 'Asha', 1000, { alone: true })
  await settle()
  for (let turn = 0; turn < 4 && game.isOn('g'); turn++) {
    if (game.isMove('g', A, 'pull')) game.move('g', A, 'pull')
    else await tick()
    await settle()
  }
  assert.equal(said.filter(text => /had a vest on/.test(text)).length, 1)
  assert.equal(coins.get('g', A, 'vest'), undefined)
})

test('a parachute gives half of a crashed bet back', async () => {
  const { shop, coins, has } = setup()
  await shop('parachute')
  const { game, said, tick } = table(createCrash, coins, () => 999_999)
  game.open('g', A, 'Asha', 1000)
  await settle()
  game.go('g')
  await settle()
  await tick()
  assert.match(said.at(-1), /-500 🪙, the parachute saved 500/)
  assert.deepEqual([has(A), coins.get('g', A, 'parachute')], [6500, 1])
})

test('3 slots, and a used up or run out one cools for an hour', async () => {
  const { shop, bet, coins, world } = setup({ rich: 50000 })
  for (const item of ['shield', 'dog', 'insurance']) assert.match(await shop(item), /bought/)
  assert.equal(await shop('mask'), LINES.slotsFull(3))
  for (let i = 0; i < 3; i++) await bet('100 up', false)
  assert.equal(await shop('mask'), LINES.slotsCooling('1h 0m'))
  assert.match(await shop(''), /slots: 2 of 3 in use, 1 cooling \(1h 0m\)/)
  world.time += HOUR
  assert.match(await shop('mask'), /bought/)
  // The shield runs out, and buying it again later doesn't skip the wait.
  world.time = coins.get('g', A, 'shield')
  assert.equal(await shop('shield'), LINES.slotsCooling('1h 0m'))
  world.time += HOUR
  assert.match(await shop('shield'), /bought/)
})

test('a dropped shield leaves its slot cooling', async () => {
  const { shop, rob } = setup({ rich: 50000 })
  await shop('shield')
  await rob()
  assert.match(await shop(''), /0 of 3 in use, 1 cooling/)
})

test('the items page fits a phone', () => {
  for (const line of help(false, 'items').split('\n')) assert.ok(line.replace(/[`*]/g, '').length <= 48, line)
})
