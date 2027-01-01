import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createCoins } from '../src/coins.js'
import { playCommands } from '../src/play.js'
import { LINES } from '../src/voice.js'

const A = ['a@lid'], B = ['b@lid']
function setup() {
  const dir = mkdtempSync(path.join(tmpdir(), 'log-test-'))
  const clock = { time: Date.parse('2026-12-30T10:00:00Z') }
  const coins = createCoins(path.join(dir, 'coins.json'), { now: () => clock.time })
  return { coins, clock, done: () => rmSync(dir, { recursive: true, force: true }) }
}

test('every change to a wallet is written down with the balance after it', () => {
  const { coins, clock, done } = setup()
  try {
    coins.add('g', A, -200, 'bet lost')
    clock.time += 60_000
    coins.add('g', A, 500, 'daily')
    coins.add('g', A, 0, 'nothing happened')
    // Nothing is written for a change that didn't happen, like taking more than there is.
    coins.add('g', B, -5000, 'bet lost')
    const { balance, entries } = coins.statement('g', A)
    assert.equal(balance, 1300)
    assert.deepEqual(entries.map(({ amount, balance, why }) => [amount, balance, why]), [[-200, 800, 'bet lost'], [500, 1300, 'daily']])
    assert.equal(entries[1].at - entries[0].at, 60_000)
    assert.deepEqual(coins.statement('g', B).entries.map(({ amount, balance }) => [amount, balance]), [[-1000, 0]])
  } finally { done() }
})

test('a pass shows on both sides, and a prize says what it was for', () => {
  const { coins, done } = setup()
  try {
    coins.pass('g', A, B, 40, '2026-12-30', { out: 'gave to Bo', in: 'got from Asha' })
    assert.deepEqual(coins.statement('g', A).entries.map(({ amount, why }) => [amount, why]), [[-40, 'gave to Bo']])
    assert.deepEqual(coins.statement('g', B).entries.map(({ amount, why }) => [amount, why]), [[40, 'got from Asha']])
    coins.earn('g', A, 30, '2026-12-30')
    assert.equal(coins.statement('g', A).entries.at(-1).why, 'game prize')
  } finally { done() }
})

test('the statement keeps the newest 150 changes, and only the ones asked for', () => {
  const { coins, done } = setup()
  try {
    for (let count = 0; count < 160; count++) coins.add('g', A, count % 2 ? 1 : -1, `change ${count}`)
    const { entries } = coins.statement('g', A, 500)
    assert.equal(entries.length, 150)
    assert.equal(entries.at(-1).why, 'change 159')
    assert.equal(coins.statement('g', A, 3).entries.length, 3)
  } finally { done() }
})

test('/log sends your statement to your own chat, and says what it is', async () => {
  const { coins, done } = setup()
  try {
    coins.add('g', A, -200, 'bet lost')
    const sent = [], dms = []
    const log = (args, chat) => playCommands({
      request: { sender: A, name: 'Asha', targets: [] }, args, chatId: 'g', send: async () => {}, say: async text => { sent.push(text) }, chat: { isGroup: false, dm: async (ids, text) => { dms.push([ids, text]); return true }, ...chat },
      activity: { nameOf: () => '' }, coins, mark: () => {}
    }).log()
    await log('')
    assert.match(sent.at(-1), /🧾 STATEMENT[\s\S]*-200  bet lost  → 800[\s\S]*balance:\* 800/)
    // In a group the numbers stay out of it: they go to the private chat.
    await log('', { isGroup: true })
    assert.deepEqual([dms.length, sent.at(-1)], [1, LINES.statementSent])
    assert.match(dms[0][1], /bet lost/)
    await log('', { isGroup: true, dm: async () => false })
    assert.equal(sent.at(-1), LINES.dmFailed)
  } finally { done() }
})
