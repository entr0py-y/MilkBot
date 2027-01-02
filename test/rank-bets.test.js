import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { createCoins } from '../src/coins.js'
import { createCrash } from '../src/crash.js'
import { playCommands } from '../src/play.js'
import { openStore } from '../src/store.js'
import { LINES } from '../src/voice.js'
import { betMost, RANKS } from '../src/xp.js'

const dir = mkdtempSync(path.join(tmpdir(), 'rank-bets-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const NEW = ['new@lid'], LORD = ['lord@lid']
// Only the lord has done enough to rank up.
const stones = { everyone: () => [{ name: 'l', ids: LORD, counts: { messages: 25_000 }, owned: 0 }] }

test('a rank sets the biggest bet, from Sippy up to Milk Lord', async () => {
  assert.deepEqual(RANKS.map(({ bet }) => bet), [500, 750, 1000, 1500, 2000, 3000, 4000, 5000])
  assert.deepEqual([betMost({ stones }, NEW), betMost({ stones }, LORD), betMost({}, NEW)], [500, 5000, 5000])

  const coins = createCoins(path.join(dir, 'coins.json')), said = []
  coins.add('g', NEW, 9000)
  const bet = async args => {
    await playCommands({
      request: { sender: NEW, targets: [] }, args, chatId: 'g', say: async text => { said.push(text) }, send: async () => {},
      chat: { isGroup: true, group: async () => ({ people: [NEW] }) }, activity: {}, coins, stones, random: () => 0, now: () => 1e12
    }).bet()
    return said.at(-1)
  }
  assert.equal(await bet('501 up'), LINES.betMax(500))
  assert.equal(coins.balance('g', NEW), 10_000)
  await bet('all up')
  assert.equal(coins.balance('g', NEW), 10_500)
})

test('joining with a reaction obeys the rank too', async () => {
  const coins = createCoins(path.join(dir, 'join.json')), sent = []
  coins.add('g', LORD, 9000)
  const crash = createCrash({
    store: openStore(path.join(dir, 'held.json')), coins, later: () => ({}), most: ids => betMost({ stones }, ids),
    say: async (_, content) => { sent.push(content.text); return { key: { id: 'm1' } } }
  })
  crash.open('g', LORD, 'Lord', 5000)
  for (let i = 0; i < 20; i++) await Promise.resolve()
  crash.reacted('g', NEW, 'New', 'm1', '🔥')
  crash.reacted('g', NEW, 'New', 'm1', '🔥')
  for (let i = 0; i < 20; i++) await Promise.resolve()
  assert.equal(crash.isIn('g', NEW), false)
  assert.equal(coins.balance('g', NEW), 1000)
  assert.equal(sent.filter(text => text === LINES.stakeOverRank('@new', 500)).length, 1)
})
