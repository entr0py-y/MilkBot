import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { createCoins } from '../src/coins.js'
import { readCommand, runCommand } from '../src/commands.js'
import { createDice, LADDER, potAt } from '../src/dice.js'
import { help, LINES } from '../src/voice.js'

const dir = mkdtempSync(path.join(tmpdir(), 'dice-test-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const A = ['a@lid', '91@s.whatsapp.net'], B = ['b@lid']
const DAY = 24 * 60 * 60_000

/** A game whose rolls come from a list. */
function setup(rolls) {
  const coins = createCoins(path.join(dir, `${Math.random()}.json`)), clock = { time: new Date(2026, 11, 29, 12).getTime() }, said = [], timers = [], marks = []
  const dice = createDice({
    coins, random: () => rolls.shift() - 1, now: () => clock.time, announce: (chat, text) => said.push(text),
    mark: (chat, ids, name, what) => marks.push(what), later: (run, ms) => { const timer = { run, ms }; timers.push(timer); return timer }
  })
  return { coins, dice, clock, said, timers, marks }
}

test('the pot climbs the ladder and banking pays it', () => {
  assert.deepEqual(LADDER.map((_, at) => potAt(at + 1)), [450, 600, 900, 1500, 2400, 3600, 6000, 9000, 15000, 30000])
  const { coins, dice } = setup([3, 5, 2])
  assert.equal(dice.start('g', A, 'Asha'), LINES.diceStart(3, { mult: 1.5, pot: 450 }, 300))
  assert.equal(dice.isMove('g', ['a@lid'], 'H'), true)
  assert.equal(dice.isMove('g', B, 'h'), false)
  assert.equal(dice.isMove('g', A, 'hello'), false)
  assert.equal(dice.move('g', A, 'higher'), LINES.diceRight(5, 1.5, 450, { mult: 2, pot: 600 }))
  assert.equal(dice.move('g', A, 'l'), LINES.diceRight(2, 2, 600, { mult: 3, pot: 900 }))
  assert.equal(dice.move('g', A, 'bank'), LINES.diceBanked(600, 1600))
  assert.equal(coins.balance('g', A), 1600)
  assert.equal(dice.isOn('g', A), false)
})

test('a wrong guess leaves only the base, the same number gives another roll for free, and it is once a day', () => {
  const { coins, dice, clock } = setup([4, 6, 4, 1, 5, 5, 2])
  dice.start('g', A, 'Asha')
  assert.equal(dice.move('g', A, 'h'), LINES.diceRight(6, 1.5, 450, { mult: 2, pot: 600 }))
  assert.equal(dice.move('g', A, 'l'), LINES.diceRight(4, 2, 600, { mult: 3, pot: 900 }))
  assert.equal(dice.move('g', A, 'h'), LINES.diceBust(1, 600, 1300, 300))
  assert.equal(coins.balance('g', A), 1300)
  assert.equal(dice.start('g', A, 'Asha'), LINES.diceDone)
  clock.time += DAY
  dice.start('g', A, 'Asha')
  assert.equal(dice.move('g', A, 'h'), LINES.diceTie(5, 300))
  // Nothing was paid or taken, and the game is still going on the same step.
  assert.equal(coins.balance('g', A), 1300)
  assert.equal(dice.start('g', A, 'Asha'), LINES.diceOn)
  assert.equal(dice.move('g', A, 'l'), LINES.diceRight(2, 1.5, 450, { mult: 2, pot: 600 }))
  assert.equal(dice.move('g', A, 'bank'), LINES.diceBanked(450, 1750))
  assert.equal(dice.start('g', A, 'Asha'), LINES.diceDone)
})

test('the top of the ladder ends the game, and walking away banks what you had', () => {
  // Up and down between 1 and 6 is always right.
  const { coins, dice, marks } = setup([1, 6, 1, 6, 1, 6, 1, 6, 1, 6, 1])
  dice.start('g', A, 'Asha')
  for (const at of LADDER.slice(0, -1).keys()) dice.move('g', A, at % 2 ? 'l' : 'h')
  assert.equal(dice.move('g', A, 'l'), LINES.diceTop(1, 100, 30000, 31000))
  assert.ok(marks.includes('diceTop'))
  const other = setup([2, 5])
  other.dice.start('g', B, 'Bo')
  other.dice.move('g', B, 'h')
  other.timers.at(-1).run()
  assert.deepEqual(other.said, [LINES.diceLeft('Bo', 450)])
  assert.equal(other.coins.balance('g', B), 1450)
  assert.equal(coins.balance('g', A), 31000)
})

test('after the day\'s paid games, dice is only for fun', () => {
  const { coins, dice } = setup([3, 5])
  for (const game of ['one', 'two', 'three']) coins.earn('g', A, 0, '2026-12-29', game)
  assert.equal(dice.start('g', A, 'Asha'), `${LINES.diceStart(3, { mult: 1.5, pot: 450 }, 300)}\n${LINES.diceNoCoins}`)
  dice.move('g', A, 'h')
  assert.equal(dice.move('g', A, 'bank'), `${LINES.diceBanked(450, 1000)}\n${LINES.diceNoCoins}`)
  assert.equal(coins.balance('g', A), 1000)
})

test('/dice starts a game in a group, and takes moves too', async () => {
  const { dice } = setup([3, 6])
  const run = async text => {
    const sent = []
    await runCommand({
      command: readCommand(text), request: { sender: ['a@lid'], name: 'Asha', quotedText: '', attachments: [], targets: [], quotedAuthor: [] }, chatId: 'g',
      send: async content => { sent.push(content) }, chat: { isGroup: true, group: async () => ({ people: [A, B], isAdmin: () => false }) }, mode: {}, dice
    })
    return sent[0]?.text
  }
  assert.equal(await run('/dice'), LINES.diceStart(3, { mult: 1.5, pot: 450 }, 300))
  assert.equal(await run('/roll h'), LINES.diceRight(6, 1.5, 450, { mult: 2, pot: 600 }))
})

test('/help dice and /help lb explain them', () => {
  assert.match(help(false, 'dice'), /DICE\*[\s\S]*\*h\*[\s\S]*100x \(3000[\s\S]*\*bank\*/)
  assert.equal(help(false, 'roll'), help(false, 'dice'))
  assert.equal(help(false, 'lb'), LINES.lbHow)
  for (const line of [...help(false, 'dice').split('\n'), ...LINES.lbHow.split('\n')]) assert.ok(line.replace(/[`*]/g, '').length <= 44, line)
})
