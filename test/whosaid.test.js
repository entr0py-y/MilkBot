import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createCoins } from '../src/coins.js'
import { readCommand } from '../src/commands.js'
import { playCommands, playWho } from '../src/play.js'
import { createSeen } from '../src/seen.js'
import { LINES } from '../src/voice.js'
import { createWhoSaid, isRiddle } from '../src/whosaid.js'

const dir = mkdtempSync(path.join(tmpdir(), 'who-'))
const MINUTE = 60_000
const people = ['a', 'b', 'c', 'd', 'e'].map(id => [`${id}@lid`, `${id}@s.whatsapp.net`])
const names = { a: 'Aman', b: 'Bo Singh', c: 'Chris', d: 'Dev' }
const nameOf = ids => names[ids[0][0]] ?? ''

/** A group where the first person wrote one message worth guessing, and then everyone talked for a while. */
function setup({ riddle = 'i once ate nine samosas in a row', author = 'a', ...options } = {}) {
  const world = { time: 1e12, timers: [] }, seen = createSeen({ now: () => world.time })
  let n = 0
  const add = (id, text, more) => seen.add('g', `m${++n}`, { ids: [`${id}@lid`], text, at: world.time, ...more })
  add(author, riddle, options)
  for (let i = 0; i < 16; i++) add('abcd'[i % 4], 'ok')
  world.time += 31 * MINUTE
  const whoSaid = createWhoSaid({ random: () => 0, later: act => { world.timers.push(act); return {} }, now: () => world.time })
  const ended = [], start = () => whoSaid.start('g', { messages: seen.list('g'), people, nameOf, end: round => ended.push(round) })
  return { world, seen, add, whoSaid, ended, start }
}

test('messages that work as a riddle, and ones that should never come back', () => {
  for (const text of ['i once ate nine samosas in a row', 'bhai kal ka exam cancel ho gaya', 'मैं आज कॉलेज नहीं आ रहा', 'who the fuck took my charger']) assert.ok(isRiddle(text), text)
  for (const text of ['ok', 'lol same bro', '/bet all my coins right now', 'look at this https://x.com/a now please', '@123456 come here right now', 'my number is 98765 43210 call me', 'the otp is on your phone', 'dadi is in the hospital since monday', 'a '.repeat(150)]) assert.ok(!isRiddle(text), text)
})

test('who said it: options, one guess each, and the first right one wins', () => {
  const { whoSaid, start, world, ended } = setup()
  const { text, options } = start()
  assert.equal(text, 'i once ate nine samosas in a row')
  // Someone who never wrote anything isn't an option.
  assert.deepEqual(options.map(({ name }) => name).sort(), ['Aman', 'Bo Singh', 'Chris', 'Dev'])
  const letter = name => options.find(option => option.name === name).letter
  for (const talk of ['hello', 'e', 'a b', 'aman is dumb', '', '1']) assert.equal(whoSaid.isGuess('g', ['b@lid'], talk), false, talk)
  assert.equal(whoSaid.isGuess('other', ['b@lid'], 'a'), false)
  assert.deepEqual(whoSaid.guess('g', people[1], letter('Dev').toLowerCase()), { result: 'wrong' })
  // No second try, under either id.
  assert.equal(whoSaid.isGuess('g', ['b@s.whatsapp.net'], letter('Aman')), false)
  assert.deepEqual(whoSaid.guess('g', people[3], 'bo singh'), { result: 'wrong' })
  const won = whoSaid.guess('g', people[2], ' AMAN ')
  assert.deepEqual([won.result, won.name, won.message.id], ['won', 'Aman', 'm1'])
  assert.equal(whoSaid.guess('g', people[4], 'a'), null)
  world.timers.forEach(act => act())
  assert.deepEqual([whoSaid.isOn('g'), ended.length], [false, 0])
  // The same message never comes twice.
  assert.equal(start(), null)
})

test('who said it: running out of time, wrong answers and the author giving it away', () => {
  const late = setup()
  late.start()
  late.world.timers[0]()
  assert.deepEqual([late.ended[0].name, late.ended[0].message.id, late.whoSaid.isOn('g')], ['Aman', 'm1', false])

  const wrong = setup()
  wrong.start()
  assert.deepEqual(['bo singh', 'chris', 'dev'].map((name, index) => wrong.whoSaid.guess('g', people[index + 1], name).result), ['wrong', 'wrong', 'over'])
  assert.equal(wrong.whoSaid.isOn('g'), false)

  const told = setup()
  told.start()
  assert.equal(told.whoSaid.guess('g', ['a@s.whatsapp.net', 'a@lid'], 'aman').result, 'told')
})

test('who said it leaves out deleted, disappeared, new and self-explaining messages', () => {
  const deleted = setup()
  deleted.seen.remove('g', 'm1')
  assert.equal(deleted.start(), null)
  // /quote can still tell what a deleted one said, so nobody can deny it.
  assert.equal(deleted.seen.find('g', 'm1').deleted, true)

  assert.equal(setup({ keepFor: 10 * MINUTE }).start(), null)
  assert.ok(setup({ keepFor: 60 * MINUTE }).start())
  assert.equal(setup({ riddle: 'its me aman the great one' }).start(), null)
  const early = setup()
  early.world.time -= 5 * MINUTE
  assert.equal(early.start(), null)
  const twice = setup()
  twice.add('b', 'I once ate nine samosas in a row!')
  assert.equal(twice.start(), null)
  const gone = setup()
  gone.world.time += 48 * 60 * MINUTE
  assert.deepEqual(gone.seen.list('g'), [])
})

test('/whosaid pays the winner and hangs the answer onto the original message', async () => {
  assert.equal(readCommand('/who').name, 'whosaid')
  const { whoSaid, seen, world } = setup(), coins = createCoins(path.join(dir, 'coins')), sent = [], revealed = [], active = []
  const saved = [], asked = [], lore = { riddles: () => saved, asked: (_, id) => { asked.push(id) } }
  let hanging = false
  const run = async () => {
    await playCommands({
      request: { sender: ['b@lid'] }, args: '', chatId: 'g', send: async content => { sent.push(content.text) }, say: async text => { sent.push(text) }, activity: { nameOf: (_, ids) => nameOf(ids), ranking: (_, [ids]) => [{ ids, count: active.includes(ids[0]) ? 5 : 0 }] }, coins, whoSaid, lore,
      hangman: { board: () => hanging }, chat: { isGroup: true, group: async () => ({ people }), messages: () => seen.list('g'), reveal: async (message, text) => { revealed.push([message.id, text]) } }
    }).whosaid()
    return sent.at(-1)
  }
  const guess = (id, text) => playWho({ whoSaid, coins, chatId: 'g', sender: [`${id}@lid`], name: 'Bo*', text })
  hanging = true
  assert.equal(await run(), LINES.finishFirst('hangman'))
  hanging = false
  assert.match(await run(), /“i once ate nine samosas in a row”[\s\S]*\*A\* [\s\S]*\*D\* /)
  assert.equal(await run(), LINES.whoOn)
  assert.deepEqual(guess('c', 'dev'), { wrong: true })
  const { line, message } = guess('b', 'aman')
  assert.deepEqual([line, message.id, coins.balance('g', ['b@lid'])], ['it was *Aman*. Bo +20 🪙', 'm1', 120])
  assert.equal(guess('d', 'aman'), null)
  assert.equal(await run(), LINES.whoEmpty)

  seen.add('g', 'x', { ids: ['c@lid'], text: 'my cat hates every single one of you', at: world.time - 40 * MINUTE })
  for (let i = 0; i < 15; i++) seen.add('g', `y${i}`, { ids: ['c@lid'], text: 'ok', at: world.time })
  await run()
  world.timers.at(-1)()
  assert.deepEqual(revealed, [['x', LINES.whoOver('Chris')]])

  // Right after a restart there's only what was saved with /lore, and who was active this week.
  const again = createWhoSaid({ random: () => 0, later: () => ({}), now: () => world.time }), start = () => again.start('g', { messages: [], saved, people, nameOf, isActive: ids => active.includes(ids[0]), end() {} })
  saved.push({ id: 'old', ids: ['d@lid'], text: 'i would fight a goose for free food', at: 5 })
  assert.equal(start(), null)
  active.push('a@lid', 'b@lid')
  const { id, options } = start()
  assert.deepEqual([id, options.map(({ name }) => name).sort()], ['old', ['Aman', 'Bo Singh', 'Dev']])
  assert.equal(asked.at(-1), 'x')
})
