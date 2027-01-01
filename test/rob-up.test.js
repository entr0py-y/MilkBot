import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createCoins } from '../src/coins.js'
import { playCommands } from '../src/play.js'
import { LINES } from '../src/voice.js'

test('you can only rob someone with as many coins as you or more', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'rob-up-test-'))
  try {
    const coins = createCoins(path.join(dir, 'coins.json'))
    coins.add('g', ['x@lid'], 2000)
    // Opening y's wallet, so they've played.
    coins.add('g', ['y@lid'], 0)
    // y has 1000, x has 300: x can't rob y.
    const sent = []
    const rob = (sender, targets) => playCommands({
      request: { sender, name: sender[0], targets }, args: '', chatId: 'g', send: async content => { sent.push(content.text ?? content) }, say: async text => { sent.push(text) },
      chat: { isGroup: true, group: async () => ({ people: [['x@lid'], ['y@lid']], isAdmin: () => false }) }, activity: { nameOf: () => '' }, coins, random: () => 0, now: () => Date.now(), mark: () => {}
    }).rob()
    await rob(['x@lid'], ['y@lid'])
    assert.equal(sent.at(-1), LINES.robPoorer)
    assert.equal(coins.balance('g', ['x@lid']), 3000)
    assert.equal(coins.balance('g', ['y@lid']), 1000)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('someone can only be robbed twice a day, by everyone together, and a rob works 55% of the time', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'rob-day-test-'))
  try {
    const world = { time: new Date(2027, 0, 2, 9).getTime(), roll: 0 }, now = () => world.time, coins = createCoins(path.join(dir, 'coins.json'), { now }), V = ['v@lid']
    const robbers = ['a', 'b', 'c', 'd', 'e'].map(id => [`${id}@lid`])
    for (const ids of [V, ...robbers]) coins.add('g', ids, 0)
    coins.add('g', V, 99_000)
    const rob = async (sender, roll) => {
      const sent = [], rolls = [roll, 0]
      await playCommands({
        request: { sender, name: 'x', targets: V }, args: '', chatId: 'g', send: async content => { sent.push(content.text) }, say: async text => { sent.push(text) },
        chat: { isGroup: true, group: async () => ({ people: [V, ...robbers], isAdmin: () => false }) }, activity: {}, coins, random: () => rolls.shift(), now
      }).rob()
      world.time += 3_600_000
      return sent[0]
    }
    const lost = async (...about) => { const before = coins.balance('g', V); const said = await rob(...about); return [before - coins.balance('g', V), said] }
    const [a, b, c, d, e] = robbers
    assert.equal((await lost(a, 54))[0], 1000)
    // One that fails pays them, and isn't one of the two.
    assert.equal((await lost(b, 55))[0], -100)
    assert.equal((await lost(c, 0))[0], 1000)
    assert.deepEqual(await lost(d, 0), [0, LINES.robEnough])
    // Being turned away doesn't use up the robber's hour, and the next day it's two again.
    assert.equal(coins.get('g', d, 'robbed'), undefined)
    world.time = new Date(2027, 0, 3, 9).getTime()
    assert.equal((await lost(d, 0))[0], 1000)
    assert.equal((await lost(e, 0))[0], 1000)
    assert.deepEqual(await lost(b, 0), [0, LINES.robEnough])
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
