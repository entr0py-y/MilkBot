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
