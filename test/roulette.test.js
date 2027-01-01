import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { createCoins } from '../src/coins.js'
import { readCommand } from '../src/commands.js'
import { createLottery } from '../src/lottery.js'
import { playCommands } from '../src/play.js'
import { createRoulette } from '../src/roulette.js'
import { openStore } from '../src/store.js'
import { LINES } from '../src/voice.js'

const dir = mkdtempSync(path.join(tmpdir(), 'roulette-test-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const A = ['a@lid', '1@s.whatsapp.net'], B = ['b@lid'], C = ['c@lid'], D = ['d@lid']
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }

/** `bullets` are the chambers the bullet goes in, one after the other. Everyone plays in the order they joined. */
function setup({ bullets = [], random } = {}) {
  const file = name => path.join(dir, `${Math.random()}-${name}.json`), held = file('held')
  const coins = createCoins(file('coins')), lottery = createLottery({ store: openStore(file('lottery')), coins }), sent = [], edits = [], marks = [], timers = []
  let loads = 0
  const make = () => createRoulette({
    store: openStore(held), coins, lottery, mark: (_, ids, name, what) => marks.push(`${name} ${what}`),
    say: async (_, content) => { (content.edit ? edits : sent).push(content); return { key: { id: `m${sent.length}` } } },
    random: random ?? (n => n === 6 && loads < bullets.length ? bullets[loads++] - 1 : n - 1), later: (act, ms) => { timers.push({ act, ms }); return {} }
  })
  const roulette = make()
  const run = async (args, sender = A, more = {}) => {
    await playCommands({
      request: { sender, name: { a: 'Asha', b: 'Bo', c: 'Cy', d: 'Dev' }[sender[0][0]], targets: [], ...more }, args, chatId: 'g', say: async text => { sent.push({ text }) }, send: async content => { sent.push(content) },
      chat: { isGroup: true, group: async () => ({ people: [A, B, C, D], isAdmin: () => true }) }, activity: {}, coins, roulette
    })[more.command ?? 'roulette']()
    await settle()
    return sent.at(-1)?.text
  }
  const join = async (ids, name, emoji = '🔥') => { roulette.reacted('g', ids, name, 'm1', emoji); await settle() }
  const say = async (ids, text) => { const emoji = roulette.move('g', ids, text); await settle(); return emoji }
  return { coins, lottery, roulette, sent, edits, marks, timers, make, run, join, say, has: ids => coins.balance('g', ids), last: () => sent.at(-1).text, late: async () => { timers.at(-1).act(); await settle() }, pot: () => lottery.status('g').pot }
}

test('/roulette takes the bet someone names, and only one they can pay', async () => {
  assert.deepEqual(['/roulette 1000', '/rr 1000', '/russianroulette 1000'].map(text => { const { name, args } = readCommand(text); return `${name} ${args}` }), Array(3).fill('roulette 1000'))
  const { run, has, roulette, coins } = setup()
  assert.equal(await run(''), LINES.rouletteHow)
  assert.equal(await run('50'), LINES.rouletteRange(100, 5000))
  assert.equal(await run('5010'), LINES.rouletteRange(100, 5000))
  assert.equal(await run('1500'), LINES.betTooMuch(1000))
  assert.equal(await run('stop'), LINES.rouletteNone)
  assert.equal(roulette.isOn('g'), false)
  coins.add('g', A, 7000)
  assert.equal(await run('all'), LINES.rouletteLobby({ stake: 5000, names: ['Asha'], seconds: 60, most: 6, open: true }))
  assert.equal(has(A), 3000)
  // Before it starts it can still be called off, and the bet comes back.
  assert.equal(await run('', A, { command: 'cancel' }), LINES.cancelled('roulette'))
  assert.equal(has(A), 8000)
})

test('everyone puts in the same, and the last one alive takes the pot', async () => {
  const { run, join, say, has, last, edits, marks, roulette, coins, sent, pot } = setup({ bullets: [2, 1] })
  coins.add('g', D, -700)
  await run('600')
  await join(B, '*Bo*')
  await join(C, 'Cy')
  await join(D, 'Dev')
  await join(D, 'Dev')
  // Too poor to join, and told so once.
  assert.deepEqual(sent.slice(1).map(({ text }) => text), [LINES.roulettePoor('@d', 300, 600)])
  // Taking the reaction away takes the coins back too, but not for whoever opened it.
  await join(C, 'Cy', '')
  await join(A, 'Asha', '')
  assert.deepEqual([has(A), has(B), has(C), has(D)], [400, 400, 1000, 300])
  await join(C, 'Cy')
  assert.match(edits.at(-1).text, /\*in:\* Asha, Bo, Cy\n\*pot:\* 1800 🪙$/)
  assert.equal(await run('go', B), LINES.rouletteJoin)
  await run('go')
  assert.match(edits.at(-1).text, /3 playing, no more joining$/)
  assert.match(last(), /\*1800\* 🪙 on the table[\s\S]*@a, your turn\. \*1 in 6\*[\s\S]*get 300 🪙 back/)
  // Only whoever has the gun, and only the word.
  assert.deepEqual([[B, 'pull'], [A, 'pull'], [A, 'Pull!'], [A, 'run'], [A, 'run bro'], [A, 'lol']].map(([ids, text]) => roulette.isMove('g', ids, text)), [false, true, true, true, false, false])
  await say(A, 'pull')
  assert.match(last(), /\*click\.\* @a lives\n\n@b, your turn\. \*1 in 5\*/)
  await say(B, 'pull')
  assert.match(last(), /BANG\.\* @b is out, -600 🪙\n2 left\. new bullet[\s\S]*@c, your turn\. \*1 in 6\*/)
  // Nobody can call it off once it's going, not even an admin, or the losers would.
  assert.equal(await run('', B, { command: 'cancel' }), LINES.rouletteNoStop)
  assert.equal(await run('stop', B), LINES.rouletteNoStop)
  await say(C, 'pull')
  assert.match(last(), /@c is out, -600 🪙\n\n🏆 @a is the last one alive and takes \*1800\* 🪙\n> \+1200, you have 2200 now$/)
  assert.deepEqual([has(A), has(B), has(C), pot(), roulette.isOn('g')], [2200, 400, 400, 0, false])
  assert.deepEqual(marks.sort(), ['Asha played:roulette', 'Asha rouletteWins', 'Asha won:roulette', 'Bo lostCoins', 'Bo played:roulette', 'Cy lostCoins', 'Cy played:roulette'])
})

test('running gives half back and the rest to the lottery, never to the winner', async () => {
  const { run, join, say, has, last, pot, marks } = setup({ bullets: [6] })
  await run('555')
  await join(B, 'Bo')
  await run('go')
  await say(A, 'run')
  assert.match(last(), /@a ran away\. 277 🪙 back, 278 goes to the lottery\n\n@b is the only one left and keeps their 555 🪙/)
  assert.deepEqual([has(A), has(B), pot()], [722, 1000, 278])
  assert.ok(!marks.some(mark => /Wins|won/.test(mark)))
  // With one chamber left it's too late.
  const late = setup({ bullets: [6] })
  await late.run('500')
  await late.join(B, 'Bo')
  await late.run('go')
  for (const ids of [A, B, A, B, A]) await late.say(ids, 'pull')
  assert.match(late.last(), /@b, your turn\. 1 chamber left, and it's that one/)
  assert.equal(await late.say(B, 'run'), '❌')
  await late.say(B, 'pull')
  assert.deepEqual([late.has(A), late.has(B)], [1500, 500])
})

test('alone it goes against the bot, and whoever sleeps gets it pulled for them', async () => {
  const { run, late, timers, last, has, pot, marks, say } = setup({ bullets: [2, 5] })
  await run('400')
  assert.equal(timers.at(-1).ms, 60_000)
  await late()
  assert.match(last(), /\*800\* 🪙 on the table[\s\S]*@a, your turn/)
  assert.equal(timers.at(-1).ms, 30_000)
  await late()
  assert.match(last(), /^@a fell asleep, so i pulled for them\n\*click\.\* @a lives\n\nmy turn\. 1 in 5/)
  assert.equal(timers.at(-1).ms, 3000)
  await late()
  assert.match(last(), /that was me\n\n🏆 @a [\s\S]*\*800\*/)
  assert.equal(has(A), 1400)
  await run('400 me')
  await late(); await late(); await late(); await late()
  // After a missed turn the next one is short.
  assert.equal(timers.at(-1).ms, 8000)
  await say(A, 'pull')
  assert.equal(last(), `${LINES.rouletteBang('@a', false, 400)}\n\n${LINES.rouletteMe}`)
  assert.deepEqual([has(A), pot()], [1000, 100])
  // Nobody can climb a board by playing the bot all day, except the one for losing coins.
  assert.deepEqual(marks, ['Asha lostCoins'])
})

test('a restart in the middle gives every bet back, once', async () => {
  const { run, join, say, has, make } = setup({ bullets: [1] })
  await run('700')
  await join(B, 'Bo')
  await join(C, 'Cy')
  await run('go')
  await say(A, 'pull')
  assert.deepEqual([has(A), has(B), has(C)], [300, 300, 300])
  make()
  assert.deepEqual([has(A), has(B), has(C)], [1000, 1000, 1000])
  make()
  assert.deepEqual([has(A), has(B), has(C)], [1000, 1000, 1000])
})

test('no coins appear or vanish between people, and everyone has the same chance', async () => {
  const wins = { a: 0, b: 0, c: 0 }
  const { coins, run, join, say, roulette, has, pot, sent } = setup({ random: n => Math.floor(Math.random() * n) })
  for (const ids of [A, B, C]) coins.add('g', ids, 1_000_000)
  const all = () => has(A) + has(B) + has(C) + pot(), before = all()
  for (let game = 0; game < 600; game++) {
    const had = { a: has(A), b: has(B), c: has(C) }, runs = game % 4 === 3
    sent.length = 0
    await run('100')
    await join(B, 'Bo'); await join(C, 'Cy')
    await run('go')
    for (let turn = 0; turn < 40 && roulette.isOn('g'); turn++) {
      const ids = [A, B, C].find(each => roulette.isMove('g', each, 'pull'))
      await say(ids, runs && Math.random() < 0.3 ? 'run' : 'pull')
    }
    assert.equal(roulette.isOn('g'), false)
    assert.equal(all(), before)
    if (!runs) for (const ids of [A, B, C]) if (has(ids) > had[ids[0][0]]) wins[ids[0][0]]++
  }
  assert.equal(wins.a + wins.b + wins.c, 450)
  for (const count of Object.values(wins)) assert.ok(count > 100 && count < 200, JSON.stringify(wins))
})
