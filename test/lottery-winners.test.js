import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createCoins } from '../src/coins.js'
import { createLottery } from '../src/lottery.js'
import { openStore } from '../src/store.js'

/** A pot of 20 coins per person, drawn with everyone's first ticket winning in turn. */
function drawFor(people) {
  const dir = mkdtempSync(path.join(tmpdir(), 'lottery-test-'))
  try {
    const coins = createCoins(path.join(dir, 'coins.json'))
    const lottery = createLottery({ store: openStore(path.join(dir, 'lottery.json')), coins, random: () => 0, now: () => Date.parse('2026-12-27T12:00:00Z') })
    for (let at = 0; at < people; at++) lottery.buy('g', [`p${at}@lid`], `P${at}`, 1)
    return lottery.draw('g', Date.parse('2026-12-27T22:00:00Z'))
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

test('the lottery pays five winners when five people are in it, and the split adds up to the pot', () => {
  const { winners, pot } = drawFor(5)
  assert.equal(pot, 1000)
  assert.deepEqual(winners.map(({ prize }) => prize), [400, 250, 150, 120, 80])
  assert.equal(winners.reduce((sum, { prize }) => sum + prize, 0), pot)
})

test('fewer people, fewer winners, and each split still adds up to the pot', () => {
  for (const [people, prizes] of [[2, [70, 30]], [3, [60, 25, 15]], [4, [50, 25, 15, 10]]]) {
    const { winners, pot } = drawFor(people)
    // Each one buys a ticket, so the pot is 20 per person, and what doesn't divide goes to the first.
    const expected = prizes.map(share => Math.floor(pot * share / 100))
    expected[0] += pot - expected.reduce((sum, prize) => sum + prize, 0)
    assert.deepEqual(winners.map(({ prize }) => prize), expected)
    assert.equal(winners.reduce((sum, { prize }) => sum + prize, 0), pot)
  }
})
