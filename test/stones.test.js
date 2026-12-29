import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import sharp from 'sharp'
import { createCards } from '../src/cards.js'
import { createCoins } from '../src/coins.js'
import { readCommand } from '../src/commands.js'
import { funCommands } from '../src/fun.js'
import { createHangman } from '../src/hangman.js'
import { playCommands, playFlag, playGuess } from '../src/play.js'
import { stonePicture } from '../src/stoneart.js'
import { createStones, findStone, STONES } from '../src/stones.js'
import { openStore } from '../src/store.js'
import { LINES } from '../src/voice.js'

const dir = mkdtempSync(path.join(tmpdir(), 'stones-test-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const A = ['a@lid', '91@s.whatsapp.net'], B = ['b@lid']
function setup() {
  const file = path.join(dir, `${Math.random()}.json`), now = {}, told = []
  const make = () => createStones({ store: openStore(file), lookUp: () => now, today: () => 'today', earned: (chat, name, fresh) => told.push([name, ...fresh.map(({ name: stone }) => stone)]) })
  return { stones: make(), make, now, told, file }
}

test('every stone has its own name and a goal somebody can reach', () => {
  assert.equal(new Set(STONES.map(({ name }) => name)).size, STONES.length)
  assert.equal(new Set(STONES.map(({ needs, goal }) => `${needs} ${goal}`)).size, STONES.length)
  for (const { name, how, colour, goal, kind } of STONES) assert.ok(/^[A-Z][A-Za-z ]+$/.test(name) && how && kind && goal > 0 && /^#[0-9a-f]{6}$/.test(colour) && !/achievement/i.test(how), name)
  assert.deepEqual(['prism', 'Prism Stone', 'first light', 'nope', ''].map(text => findStone(text)?.name), ['Prism', 'Prism', 'First Light', undefined, undefined])
})
test('stones are given once, all at once when several are due, and never taken back', () => {
  const { stones, make, now, told } = setup()
  assert.deepEqual(stones.mark('g', A, 'Asha', 'claims').map(({ name }) => name), ['First Light'])
  assert.deepEqual(stones.mark('g', A, 'Asha', 'claims'), [])
  Object.assign(now, { heroes: 26, fives: 1, coins: 600 })
  stones.check('g', ['91@s.whatsapp.net'], 'Asha')
  assert.deepEqual(told, [['Asha', 'First Light'], ['Asha', 'Quintet', 'Vault', 'Sunfire', 'Copper']])
  // Spending the coins and a restart change nothing.
  now.coins = 3
  const next = make()
  assert.deepEqual(next.check('g', A, 'Asha'), [])
  const all = next.of(A), one = name => all.find(stone => stone.name === name)
  assert.deepEqual([one('Copper').has, one('Pantheon').has, one('Pantheon').at, one('Genesis').at, one('Genesis').goal], [true, false, 26, 5, STONES.length - 1])
  assert.deepEqual([next.owners('Vault', [A, B]), next.owners('Myth', [A, B]), next.ranking([A, B])], [['Asha'], [], [{ name: 'Asha', ids: A, count: 5 }]])
  // Another group only hears about its own people.
  assert.deepEqual([next.owners('Vault', [B]), next.ranking([B])], [[], []])
})
test('stones from before, one list per group, become one', () => {
  const file = path.join(dir, 'old.json')
  writeFileSync(file, JSON.stringify({
    g: [{ ids: ['a@lid'], name: 'Asha', counts: { words: 2, messages: 70 }, have: { Echo: '2026-12-01' } }],
    h: [{ ids: A, name: '', counts: { words: 1, messages: 50 }, have: { Copper: '2026-12-02' } }, { ids: B, name: 'Bo', counts: {}, have: {} }]
  }))
  const stones = createStones({ store: openStore(file) }), all = stones.of(A), one = name => all.find(stone => stone.name === name)
  assert.deepEqual([one('Echo').has, one('Copper').has, one('Roar').at, one('Gallows').at], [true, true, 120, 3])
  assert.deepEqual(stones.check('g', A, 'Asha').map(({ name }) => name), ['Gallows'])
  assert.deepEqual(stones.ranking([A, B]).map(({ name, count }) => [name, count]), [['Asha', 3]])
})
test('messages are counted without writing every time, and the last stone needs all the others', () => {
  const { stones, make, now, told } = setup()
  for (let i = 0; i < 99; i++) stones.mark('g', B, 'Bo', 'messages')
  assert.equal(make().of(B).find(({ name }) => name === 'Echo').at, 0)
  assert.deepEqual(stones.mark('g', B, 'Bo', 'messages').map(({ name }) => name), ['Echo'])
  stones.mark('g', B, 'Bo', 'messages')
  stones.save()
  assert.equal(make().of(B).find(({ name }) => name === 'Roar').at, 101)
  for (const { needs, goal } of STONES) if (needs !== 'all') now[needs] = Math.max(now[needs] ?? 0, goal)
  assert.equal(stones.check('g', B, 'Bo').at(-1).name, 'Genesis')
  assert.equal(told.at(-1).length, STONES.length)
})
test('the games count what they should', async () => {
  const marks = [], mark = (chat, ids, name, what) => marks.push(`${name} ${what}`), clock = { time: 1e9 }, coins = createCoins(path.join(dir, 'c.json'))
  const cards = createCards({ store: openStore(path.join(dir, 'cards.json')), coins, now: () => clock.time, mark, later: () => ({}) })
  const show = n => { clock.time += 16 * 60_000; cards.spawn('g'); cards.force('g', n); clock.time += 21_000 }
  cards.turnOn('g')
  cards.spawn('g')
  cards.force('g', 255)
  clock.time += 5000
  cards.claim('g', A, 'Asha', 'batman')
  assert.deepEqual(marks.splice(0), ['Asha claims', 'Asha quick', 'Asha clean'])
  show(141)
  cards.claim('g', B, 'Bo', 'thor')
  cards.claim('g', B, 'Bo', 'hulk')
  assert.deepEqual(marks.splice(0), ['Bo claims'])
  cards.offer('g', A, B, 255, 141)
  cards.settle('g', B, true)
  assert.deepEqual(marks.splice(0).sort(), ['Asha cardTrades', 'Bo cardTrades'])

  const hangman = createHangman({ pick: list => list.find(({ word }) => word === 'pizza') })
  hangman.start('g', A)
  playGuess({ hangman, coins, chatId: 'g', sender: A, name: 'Asha', text: 'p', mark })
  playGuess({ hangman, coins, chatId: 'g', sender: A, name: 'Asha', text: 'pizza', mark })
  playFlag({ flags: { guess: () => ({ country: 'india' }) }, coins, chatId: 'g', sender: B, name: 'Bo', text: '', mark })
  playFlag({ flags: { guess: () => null }, coins, chatId: 'g', sender: B, name: 'Bo', text: '', mark })
  assert.deepEqual(marks.splice(0), ['Asha words', 'Bo flags'])

  let dice = 0
  const bet = async args => { clock.time += 60_000; await playCommands({ request: { sender: A, name: 'Asha' }, args, chatId: 'g', send: async () => {}, say: async () => {}, chat: { isGroup: true, group: async () => ({ people: [A, B] }) }, activity: {}, coins, asked: new Map(), mark, random: () => dice, now: () => clock.time }).bet() }
  coins.add('g', A, 500 - coins.balance('g', A))
  // Wins and losses are counted for /stats and /shame, next to what earns stones.
  const earned = () => marks.splice(0).filter(each => !/ (?:betsWon|betsLost)$/.test(each))
  await bet('499 up')
  assert.deepEqual(earned(), [])
  await bet('500 u')
  dice = 99
  coins.add('g', A, 200 - coins.balance('g', A))
  await bet('all down')
  assert.deepEqual(earned(), ['Asha highRoll', 'Asha broke'])
})
test('/stones shows them as a picture, as a list, one by one and ranked', async () => {
  const { stones, now } = setup(), sent = []
  now.heroes = 7
  const run = async (args = '', over = {}) => {
    sent.length = 0
    const send = async content => { sent.push(content) }
    await funCommands({ request: { sender: A, targets: [], name: 'Asha', ...over }, args, chatId: 'g', send, say: text => send({ text }), chat: { isGroup: true, group: async () => ({ people: [A, B] }) }, activity: { nameOf: () => 'Bo' }, stones }).stones()
    return sent[0].text ?? sent[0]
  }
  assert.equal(await run('top'), LINES.stoneNobody)
  const { image, caption } = await run()
  assert.ok(caption.includes(`ASHA'S STONES* (1 of ${STONES.length})`))
  assert.deepEqual([(await sharp(image).metadata()).format, (await sharp(image).metadata()).width > 1200], ['jpeg', true])
  const list = await run('list')
  assert.match(list, /\*HEROES\*[\s\S]*💎 \*Quintet\* own 5 different heroes\n▫️ \*Vault\* own 25 different heroes \(7\/25\)/)
  assert.match(await run('vault stone'), /Vault Stone\*\nown 25 different heroes\nyou're at 7 of 25\nnobody here/)
  assert.match(await run('quintet'), /you have it\nin here: Asha/)
  assert.equal(await run('banana'), LINES.stoneWho)
  assert.match(await run('top'), /1\. Asha: \*1\*/)
  assert.match((await run('', { targets: B })).caption, /BO'S STONES/)
  assert.ok(await stonePicture(stones.of(B)))
  assert.deepEqual([readCommand('/stones').name, readCommand('/stone prism').args], ['stones', 'prism'])
  assert.match(LINES.stoneNew('Asha', [STONES[5]]), /\*Asha\* found the \*Prism Stone\*\nget a 6 star hero/)
  assert.match(LINES.stoneNew('Asha', STONES.slice(0, 2)), /found 2 stones\n\*First Light Stone\*, claim/)
})
