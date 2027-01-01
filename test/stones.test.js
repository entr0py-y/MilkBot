import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import sharp from 'sharp'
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
  assert.deepEqual(['copper', 'Copper Stone', 'snake eyes', 'nope', ''].map(text => findStone(text)?.name), ['Copper', 'Copper', 'Snake Eyes', undefined, undefined])
})
test('stones are given once, all at once when several are due, and never taken back', () => {
  const { stones, make, now, told } = setup()
  assert.deepEqual(stones.mark('g', A, 'Asha', 'diceTop').map(({ name }) => name), ['Snake Eyes'])
  assert.deepEqual(stones.mark('g', A, 'Asha', 'diceTop'), [])
  Object.assign(now, { dex: 41, badges: 2, coins: 6000 })
  stones.check('g', ['91@s.whatsapp.net'], 'Asha')
  assert.deepEqual(told, [['Asha', 'Snake Eyes'], ['Asha', 'Copper', 'Pathfinder', 'Wildheart', 'Menagerie']])
  // Spending the coins and a restart change nothing.
  now.coins = 3
  const next = make()
  assert.deepEqual(next.check('g', A, 'Asha'), [])
  const all = next.of(A), one = name => all.find(stone => stone.name === name)
  assert.deepEqual([one('Copper').has, one('Summit').has, one('Summit').at, one('Genesis').at, one('Genesis').goal], [true, false, 2, 5, STONES.length - 1])
  assert.deepEqual([next.owners('Menagerie', [A, B]), next.owners('Myth', [A, B]), next.ranking([A, B])], [['Asha'], [], [{ name: 'Asha', ids: A, count: 5 }]])
  // Another group only hears about its own people.
  assert.deepEqual([next.owners('Menagerie', [B]), next.ranking([B])], [[], []])
})
test('stones of the card game are gone, and the last one can still be reached', () => {
  const file = path.join(dir, 'cards-before.json')
  writeFileSync(file, JSON.stringify({ everyone: [{ ids: A, name: 'Asha', counts: { claims: 9, cardWins: 3 }, have: { Copper: '2026-12-19', 'First Light': '2026-12-20', Vault: '2026-12-21', Prism: '2026-12-22' } }] }))
  const stones = createStones({ store: openStore(file) })
  assert.deepEqual([stones.of(A).filter(({ has }) => has).length, stones.recent(A).map(({ name }) => name), stones.ranking([A])[0].count], [1, ['Copper'], 1])
  assert.ok(!STONES.some(({ how }) => /hero|card/.test(how)))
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
  const hangman = createHangman({ pick: list => list.find(({ word }) => word === 'pizza') })
  hangman.start('g', A)
  playGuess({ hangman, coins, chatId: 'g', sender: A, name: 'Asha', text: 'p', mark })
  playGuess({ hangman, coins, chatId: 'g', sender: A, name: 'Asha', text: 'pizza', mark })
  playFlag({ flags: { guess: () => ({ country: 'india' }) }, coins, chatId: 'g', sender: B, name: 'Bo', text: '', mark })
  playFlag({ flags: { guess: () => null }, coins, chatId: 'g', sender: B, name: 'Bo', text: '', mark })
  assert.deepEqual(marks.splice(0), ['Asha words', 'Bo flags'])

  let dice = 0
  const bet = async args => { clock.time += 60_000; await playCommands({ request: { sender: A, name: 'Asha' }, args, chatId: 'g', send: async () => {}, say: async () => {}, chat: { isGroup: true, group: async () => ({ people: [A, B] }) }, activity: {}, coins, asked: new Map(), mark, random: () => dice, now: () => clock.time }).bet() }
  coins.add('g', A, 5000 - coins.balance('g', A))
  // Wins and losses are counted for /stats and /shame, next to what earns stones.
  const earned = () => marks.splice(0).filter(each => !/ (?:betsWon|betsLost|lostCoins)$/.test(each))
  await bet('4990 up')
  assert.deepEqual(earned(), [])
  await bet('5000 u')
  dice = 99
  coins.add('g', A, 2000 - coins.balance('g', A))
  await bet('all down')
  assert.deepEqual(earned(), ['Asha highRoll', 'Asha broke'])
})
test('/stones shows them as a picture, as a list, one by one and ranked', async () => {
  const { stones, now } = setup(), sent = []
  now.dex = 12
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
  assert.match(list, /\*JOURNEY\*[\s\S]*💎 \*Wildheart\* catch 10 different ones in \/poke\n▫️ \*Menagerie\* catch 40 different ones in \/poke \(12\/40\)/)
  assert.match(await run('menagerie stone'), /Menagerie Stone\*\ncatch 40 different ones in \/poke\nyou're at 12 of 40\nnobody here/)
  assert.match(await run('wildheart'), /you have it\nin here: Asha/)
  assert.equal(await run('banana'), LINES.stoneWho)
  assert.match(await run('top'), /1\. Asha: \*1\*/)
  assert.match((await run('', { targets: B })).caption, /BO'S STONES/)
  assert.ok(await stonePicture(stones.of(B)))
  assert.deepEqual([readCommand('/stones').name, readCommand('/stone copper').args], ['stones', 'copper'])
  assert.match(LINES.stoneNew('Asha', [STONES[0]]), /\*Asha\* found the \*Copper Stone\*\nhave 5000 coins/)
  assert.match(LINES.stoneNew('Asha', STONES.slice(0, 2)), /found 2 stones\n\*Copper Stone\*, have/)
})
