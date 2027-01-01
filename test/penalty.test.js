import assert from 'node:assert/strict'
import test from 'node:test'
import { cornerOf, createPenalty, KICK_MS, winnerOf } from '../src/penalty.js'

const flush = () => new Promise(resolve => setImmediate(resolve))
function setup() {
  const sent = [], marks = [], paid = [], waiting = []
  const game = createPenalty({ random: () => 1, say: async (chat, content) => { sent.push(content); return { key: { id: `m${sent.length}` } } }, pay: (chat, ids, amount) => { paid.push([ids[0], amount]); return amount }, mark: (chat, ids, name, what) => marks.push(`${ids[0]} ${what}`), later: (act, ms) => { waiting.push({ act, ms }) } })
  const start = async () => {
    game.challenge('g', ['a'], 'Asha', ['b'])
    await flush()
    assert.equal(game.accept('g', ['c'], 'Cy'), false)
    assert.ok(game.reacted('g', ['b'], 'Bo', 'm1', '👍'))
    await flush()
  }
  return { game, sent, marks, paid, waiting, start }
}

test('corners and who wins', () => {
  assert.deepEqual(['left', ' M ', 'right!', '3', 'leftover', 'hi'].map(cornerOf), [0, 1, 2, 2, null, null])
  assert.equal(winnerOf([[true, true, true], [false, false, false]]), 0)
  assert.equal(winnerOf([[true, true], [false, false]]), null)
  assert.equal(winnerOf([[true, true, true, true, false], [true, true, true, true]]), null)
  assert.equal(winnerOf([Array(5).fill(true), Array(5).fill(true)]), null)
  assert.equal(winnerOf([Array(10).fill(true), Array(10).fill(true)]), 'draw')
})

test('both pick in private, and the winner is paid once it is decided', async () => {
  const { game, sent, marks, paid, start } = setup()
  await start()
  assert.equal(game.heard(['c'], 'left'), null)
  assert.equal(game.heard(['a'], 'hello'), null)
  assert.match(game.heard(['a'], 'left'), /shooting left/)
  assert.match(game.heard(['a'], 'right'), /already/)
  assert.match(game.heard(['b'], 'right'), /diving right/)
  await flush()
  assert.match(sent.at(-1).text, /GOAL.*Bo shoots|GOAL.*@b shoots/s)
  // Asha always scores and Bo is always saved.
  for (let turn = 1; game.isOn('g'); turn = 1 - turn) {
    game.heard(['a'], turn ? 'left' : 'left')
    game.heard(['b'], turn ? 'left' : 'right')
    await flush()
  }
  assert.deepEqual(paid, [['a', 450]])
  assert.ok(marks.includes('a penaltyWins') && marks.includes('b played:penalty'))
  assert.match(sent.at(-1).text, /@a wins the shootout \+450/)
})

test('whoever never picks loses, without pay before a real game', async () => {
  const { game, sent, paid, waiting, start } = setup()
  await start()
  game.heard(['a'], '1')
  waiting.filter(({ ms }) => ms === KICK_MS).at(-1).act()
  await flush()
  assert.equal(game.isOn('g'), false)
  assert.deepEqual(paid, [])
  assert.match(sent.at(-1).text, /@b never picked, so this one is off/)
})
