import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { createStones } from '../src/stones.js'
import { openStore } from '../src/store.js'
import { LINES } from '../src/voice.js'
import { RANKS, rankOf, standingOf, xpBoard, xpOf } from '../src/xp.js'

const dir = mkdtempSync(path.join(tmpdir(), 'xp-test-'))
after(() => rmSync(dir, { recursive: true, force: true }))

test('ranks start where they say, and only the last one has nothing above it', () => {
  for (const [index, { at, name }] of RANKS.entries()) {
    assert.equal(rankOf(at).name, name)
    if (index) assert.equal(rankOf(at - 1).name, RANKS[index - 1].name)
  }
  assert.equal(rankOf(1e9).next, null)
  assert.equal(new Set(RANKS.map(({ emoji }) => emoji)).size, RANKS.length)
})

test('what someone already did counts, biggest first', () => {
  const { total, parts } = xpOf({ counts: { messages: 100, commands: 5, stickers: 2, 'played:flag': 3, flagWins: 1, 'won:flag': 1 }, stones: 2, badges: 1, dex: 4 })
  assert.equal(total, 100 + 10 + 6 + 30 + 25 + 200 + 150 + 40)
  // From when there was a card game. Nobody loses a rank they had.
  assert.equal(xpOf({ counts: { claims: 4, cardWins: 2, cardTrades: 1 } }).total, 60 + 50 + 10)
  assert.deepEqual(parts.map(({ xp }) => xp), parts.map(({ xp }) => xp).sort((a, b) => b - a))
})

test('everyone with XP is ranked, and someone new has none', () => {
  const stones = createStones({ store: openStore(path.join(dir, 's.json')) })
  stones.mark('g', ['a@lid'], 'Asha', 'messages', 90)
  stones.mark('g', ['b@lid'], 'Ben', 'messages', 300)
  assert.deepEqual(xpBoard({ stones }).map(({ name }) => name), ['Ben', 'Asha'])
  const asha = standingOf({ stones }, ['a@lid']), nobody = standingOf({ stones }, ['c@lid'])
  assert.deepEqual([asha.place, asha.people, asha.rank.name], [2, 2, 'Sippy'])
  assert.deepEqual([nobody.total, nobody.place], [0, null])
  assert.match(LINES.xp('@a', asha), /90 xp, #2 of 2/)
  assert.match(LINES.xp('@c', nobody), /@c, 0 xp\n/)
  for (const line of LINES.xpRanks(RANKS).split('\n')) assert.ok(line.length <= 48, line)
})
