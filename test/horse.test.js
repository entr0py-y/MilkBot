import assert from 'node:assert/strict'
import test from 'node:test'
import { createHorse, HORSE_LOBBY_MS } from '../src/horse.js'

const flush = () => new Promise(resolve => setImmediate(resolve))
function setup({ random = () => 0 } = {}) {
  const wallets = new Map(), sent = [], marks = [], beats = [], waiting = []
  const coins = { balance: (chat, ids) => wallets.get(ids[0]) ?? 100, add(chat, ids, amount) { wallets.set(ids[0], this.balance(chat, ids) + amount) } }
  const game = createHorse({ coins, random, say: async (chat, content) => { sent.push(content); return { key: { id: `m${sent.length}` } } }, mark: (chat, ids, name, what) => marks.push(`${ids[0]} ${what}`), beat: (...about) => beats.push(about), later: (act, ms) => { waiting.push({ act, ms }) } })
  const run = async () => { while (waiting.length) { waiting.shift().act(); await flush() } }
  return { game, coins, sent, marks, beats, waiting, run }
}

test('everyone on the winning horse splits the pot, and reactions join or pick', async () => {
  // Every horse moves the same and every toss is level, so horse 1 comes first.
  const { game, coins, sent, marks, beats, run } = setup()
  game.open('g', ['a'], 'Asha', 50, 1)
  await flush()
  assert.ok(game.reacted('g', ['b'], 'Bo', 'm1', '1️⃣'))
  game.reacted('g', ['c'], 'Cy', 'm1', '2️⃣')
  game.reacted('g', ['d'], 'Di', 'm1', '👍')
  assert.equal(coins.balance('g', ['b']), 50)
  game.reacted('g', ['d'], 'Di', 'm1', '')
  assert.equal(coins.balance('g', ['d']), 100)
  await run()
  assert.equal(game.isOn('g'), false)
  assert.deepEqual(['a', 'b', 'c'].map(id => coins.balance('g', [id])), [125, 125, 50])
  assert.ok(marks.includes('a horseWins') && marks.includes('c played:horse') && marks.includes('c lostCoins') && !marks.includes('a lostCoins') && !marks.includes('c horseWins'))
  assert.equal(beats.length, 1)
  assert.match(sent.at(-1).text, /horse 1\*.*\n\n🏆 @a, @b take \+25 🪙 each/s)
})

test('when nobody backed the first horse, the best backed one counts', async () => {
  const { game, coins, sent, run } = setup()
  game.open('g', ['a'], 'Asha', 40, 3)
  await flush()
  game.join('g', ['b'], 'Bo', 5)
  await run()
  assert.deepEqual([coins.balance('g', ['a']), coins.balance('g', ['b'])], [140, 60])
  assert.match(sent.at(-1).text, /nobody backed it, so horse 3/)
})

test('alone, stopped or too poor: the coins stay', async () => {
  const { game, coins, waiting, run } = setup()
  game.open('g', ['a'], 'Asha', 100)
  await flush()
  assert.equal(waiting[0].ms, HORSE_LOBBY_MS)
  await run()
  assert.equal(coins.balance('g', ['a']), 100)
  game.open('g', ['a'], 'Asha', 100)
  await flush()
  coins.add('g', ['b'], -90)
  game.reacted('g', ['b'], 'Bo', 'm3', '👍')
  assert.equal(game.isIn('g', ['b']), false)
  game.stop('g')
  assert.equal(coins.balance('g', ['a']), 100)
})
