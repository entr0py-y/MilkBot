import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { BOUNTY_MS, createBounties } from '../src/bounty.js'
import { createCoins } from '../src/coins.js'
import { createCrash } from '../src/crash.js'
import { createDuels } from '../src/duel.js'
import { playCommands } from '../src/play.js'
import { createRoulette } from '../src/roulette.js'
import { createScramble } from '../src/scramble.js'
import { openStore } from '../src/store.js'
import { createTtt } from '../src/ttt.js'
import { LINES } from '../src/voice.js'

const dir = mkdtempSync(path.join(tmpdir(), 'bounty-test-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const A = ['a@lid', '1@s.whatsapp.net'], B = ['b@lid'], C = ['c@lid'], D = ['d@lid'], DAY = 24 * 60 * 60_000
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }
const names = { a: 'Asha', b: 'Bo', c: 'Cy', d: 'Dev' }

function setup({ rich = 4000 } = {}) {
  const file = name => path.join(dir, `${Math.random()}-${name}.json`), kept = file('bounties'), world = { time: new Date(2026, 11, 30, 12).getTime() }, sent = [], said = []
  const now = () => world.time, coins = createCoins(file('coins'), { now }), duels = createDuels({ now })
  const make = () => createBounties({ store: openStore(kept), coins, now, say: (chat, content) => said.push(content), later: act => { act(); return {} } })
  const bounties = make()
  for (const ids of [A, B, C, D]) coins.add('g', ids, rich)
  world.time += 2 * DAY
  const run = async (command, args = '', { sender = A, targets = [], more = {}, ...rest } = {}) => {
    await playCommands({
      request: { sender, targets, name: names[sender[0][0]], ...rest }, args, chatId: 'g', say: async text => { sent.push({ text }) }, send: async content => { sent.push(content); return { key: { id: 'm1' } } },
      chat: { isGroup: true, group: async () => ({ people: [A, B, C, D], isAdmin: () => false }) }, activity: { nameOf: (_, ids) => names[ids[0][0]] }, coins, duels, bounties, now, random: n => n - 1, ...more
    })[command]()
    await settle()
    return sent.at(-1)?.text
  }
  return { coins, bounties, world, sent, said, make, run, on: (ids, amount, sender) => run('bounty', `@x ${amount}`, { sender, targets: [ids[0]] }), has: ids => coins.balance('g', ids) }
}

test('/bounty adds up, and lists who is wanted', async () => {
  const { run, on, has, bounties, sent } = setup()
  assert.equal(await run('bounty'), LINES.bountyBoard([]))
  assert.equal(await run('bounty', '1000'), LINES.bountyHow)
  assert.equal(await run('bounty', '@b', { targets: B }), LINES.bountyHow)
  assert.equal(await run('bounty', '1000', { tagsMe: true }), LINES.bountyMe)
  assert.equal(await on(A, 1000, A), LINES.bountySelf)
  assert.equal(await on(B, 50, A), LINES.bountyMin(200))
  assert.equal(await on(['x@lid'], 500, A), LINES.coinsNobody)
  assert.equal(await on(B, 1000, A), LINES.bountyPlaced({ who: '@b', by: 'Asha', amount: 1000, total: 1000 }))
  assert.deepEqual(sent.at(-1).mentions, ['b@lid'])
  assert.match(await on(B, 500, C), /Cy put \*500\* 🪙 on your head\. that makes \*1500\*/)
  await on(A, 600, B)
  assert.match(await run('bounty'), /1\. Bo, \*1500\* 🪙 from Asha, Cy\n2\. Asha, \*600\* 🪙 from Bo/)
  assert.deepEqual([has(A), has(B), has(C), bounties.total('g', B), bounties.total('other', B)], [4000, 4400, 4500, 1500, 0])
})

test('/bounty takes as much as someone has, but not from a new wallet, like /give', async () => {
  const { on, run, coins, has } = setup()
  assert.equal(await on(B, 5010, A), LINES.betTooMuch(5000))
  await on(B, 5000, A)
  assert.equal(has(A), 0)
  coins.add('g', A, 10000)
  await on(B, 7000, A)
  assert.equal(await run('give', '@c 3000', { targets: C }), LINES.gave('@c', 3000))
  assert.deepEqual([has(A), has(C)], [0, 8000])
  // Extra numbers would be free money.
  const fresh = coins.handing('g', ['new@lid'])
  assert.deepEqual([fresh.wait, fresh.owes], [DAY, 0])
})

test('whoever beats them collects, winners share, and the bot gets nothing', async () => {
  const { on, bounties, has, said } = setup()
  await on(B, 1001, A)
  bounties.beat('g', 'bomb', [{ ids: [], bot: true }], [{ ids: B }])
  bounties.beat('g', 'bomb', [{ ids: B }], [{ ids: C }])
  bounties.beat('other', 'bomb', [{ ids: C }], [{ ids: B }])
  assert.equal(said.length, 0)
  bounties.beat('g', 'imposter', [{ ids: C }, { ids: D }], [{ ids: B }])
  bounties.beat('g', 'imposter', [{ ids: C }], [{ ids: B }])
  assert.deepEqual([has(C), has(D), has(B), said.length], [5501, 5500, 5000, 1])
  assert.equal(said[0].text, '🎯 *BOUNTY COLLECTED*\n@c, @d beat @b in imposter and split *1001* 🪙, 500 each')
  assert.deepEqual(said[0].mentions, ['c@lid', 'd@lid', 'b@lid'])
})

test('a bounty survives a restart, and goes back after a week', async () => {
  const { on, has, world, make } = setup()
  await on(B, 1000, A)
  await on(B, 400, C)
  world.time += BOUNTY_MS - 1
  const next = make()
  assert.deepEqual([next.total('g', B), next.expired()], [1400, []])
  world.time++
  assert.deepEqual([next.expired(), next.expired()], [[{ chat: 'g', name: 'Bo', total: 1400 }], []])
  assert.deepEqual([has(A), has(C)], [5000, 5000])
  const other = setup()
  await other.on(B, 1000, A)
  other.bounties.drop('g')
  assert.deepEqual([other.has(A), other.bounties.board('g')], [5000, []])
})

test('real games pay it out: a duel, tic tac toe, a race, roulette and crash', async () => {
  const { on, run, has, bounties, coins, said } = setup(), { beat } = bounties
  const place = async () => { await on(B, 200, D) }
  const taken = game => { assert.match(said.at(-1).text, new RegExp(`@a beat @b in ${game} and gets \\*200\\*`)); assert.equal(bounties.total('g', B), 0) }

  await place()
  await run('duel', '@b 100', { targets: B })
  // The one who asked rolls first: 6 against 1.
  const rolls = [5, 0]
  await run('duel', 'yes', { sender: B, more: { random: () => rolls.shift() } })
  taken('a duel')

  await place()
  const ttt = createTtt({ say: async () => ({ key: { id: 'm1' } }), draw: async () => Buffer.from('x'), pay: () => 0, random: () => 1, later: () => ({}), beat })
  ttt.challenge('g', A, 'Asha', B); await settle(); ttt.reacted('g', B, 'Bo', 'm1', '👍'); await settle()
  for (const [at, move] of [...'14253'].entries()) { ttt.move('g', at % 2 ? B : A, move); await settle() }
  taken('tic tac toe')

  await place()
  let timers = []
  const tick = async () => { const due = timers; timers = []; for (const act of due) await act(); await settle() }
  const scramble = createScramble({ later: act => { timers.push(act); return {} } })
  await run('scramble', '', { more: { scramble } })
  scramble.race.reacted('g', A, 'Asha', 'm1', '🔥'); scramble.race.reacted('g', B, 'Bo', 'm1', '🔥')
  await tick()
  for (let round = 0; round < 10; round++) { await tick(); scramble.guess('g', A, scramble.race.current('g').word) }
  await tick()
  taken('scramble')

  await place()
  const say = async () => ({ key: { id: 'm1' } }), late = []
  // Bo goes second, and the bullet is in the second chamber.
  const roulette = createRoulette({ say, coins, beat, later: act => { late.push(act); return {} }, random: n => n === 6 ? 1 : n - 1 })
  roulette.open('g', A, 'Asha', 100); await settle(); roulette.reacted('g', B, 'Bo', 'm1', '🔥'); roulette.go('g'); await settle()
  roulette.move('g', A, 'pull'); await settle(); roulette.move('g', B, 'pull'); await settle()
  taken('roulette')

  await place()
  const crash = createCrash({ say, coins, beat, later: act => { late.push(act); return {} }, random: () => 0 })
  crash.open('g', A, 'Asha', 100); await settle(); crash.join('g', B, 'Bo', 100); crash.go('g'); await settle()
  late.at(-1)(); await settle(); crash.move('g', B, 'out')
  late.at(-1)(); await settle(); crash.move('g', A, 'out'); await settle()
  taken('crash')
  assert.ok(has(A) > 5000)
})
