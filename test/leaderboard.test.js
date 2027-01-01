import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import sharp from 'sharp'
import { createCoins } from '../src/coins.js'
import { readCommand, runCommand } from '../src/commands.js'
import { renderProfileCard } from '../src/profile.js'
import { createStones, STONES } from '../src/stones.js'
import { openStore } from '../src/store.js'
import { LINES } from '../src/voice.js'

const dir = mkdtempSync(path.join(tmpdir(), 'lb-test-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const A = ['a@lid'], B = ['b@lid'], C = ['c@lid'], D = ['d@lid']
const stonesOf = (day = { value: '2026-12-01' }) => createStones({ store: openStore(path.join(dir, `${Math.random()}.json`)), today: () => day.value })

test('game wins earn the new stones, also counted across games', () => {
  const stones = stonesOf()
  const got = what => stones.mark('g', A, 'Asha', what).map(({ name }) => name)
  got('flagWins'), got('flagWins')
  assert.deepEqual(got('flagWins'), ['Comet'])
  // Wins in 6 different games.
  for (const what of ['pokeGuessWins', 'zoomWins', 'closestWins', 'mathWins']) got(what)
  assert.deepEqual(got('bombWins'), ['Nomad'])
  for (let i = 0; i < 42; i++) got('words')
  assert.ok(stones.of(A).find(({ name }) => name === 'Champion').has)
  assert.deepEqual([got('betsWon'), got('songs'), got('stickers')].flat(), [])
})

test('the newest 3 stones come first, with the day they were found', () => {
  const day = { value: '2026-12-01' }, stones = stonesOf(day)
  stones.mark('g', A, 'Asha', 'diceTop')
  day.value = '2026-12-05'
  stones.mark('g', A, 'Asha', 'quotes', 5)
  day.value = '2026-12-09'
  stones.mark('g', A, 'Asha', 'flagWins', 3)
  stones.mark('g', A, 'Asha', 'married')
  const recent = stones.recent(A)
  assert.deepEqual(recent.map(({ name, day: found }) => `${name} ${found}`), ['Heart 2026-12-09', 'Comet 2026-12-09', 'Memory 2026-12-05'])
  assert.equal(recent[0].index, STONES.findIndex(({ name }) => name === 'Heart'))
  assert.deepEqual(stones.recent(B), [])
})

test('the profile card shows stamps under the list, and empty places without them', async () => {
  const card = stamps => renderProfileCard({ name: 'Asha', stamps })
  const [none, plain, three] = await Promise.all([card(null), card([]), card(STONES.slice(0, 3).map((stone, index) => ({ ...stone, index, day: '2026-12-09' })))])
  const pixels = async image => (await sharp(image).extract({ left: 76, top: 1720, width: 928, height: 130 }).raw().toBuffer())
  const [a, b, c] = await Promise.all([none, plain, three].map(pixels))
  assert.ok(!a.equals(b) && !b.equals(c))
  assert.equal((await sharp(three).metadata()).height, 1920)
})

function setup(more = () => {}) {
  const stones = stonesOf(), coins = createCoins(path.join(dir, `${Math.random()}-coins.json`))
  coins.add('g', A, 500), coins.add('g', B, 9000), coins.add('other', D, 40000)
  stones.mark('g', A, 'Asha', 'words', 2), stones.mark('g', B, 'Bo', 'words'), stones.mark('g', B, 'Bo', 'bombWins', 4), stones.mark('g', A, 'Asha', 'diceTop')
  // Someone who was never in this group.
  stones.mark('other', D, 'Dev', 'words', 5), stones.mark('other', D, 'Dev', 'messages', 120), stones.mark('g', A, 'Asha', 'messages', 30)
  more(stones)
  const run = async (text, isGroup = true) => {
    const sent = []
    await runCommand({
      command: readCommand(text), request: { sender: A, name: 'Asha', quotedText: '', attachments: [], targets: [], quotedAuthor: [] }, chatId: isGroup ? 'g' : 'a@lid',
      send: async content => { sent.push(content) }, chat: { isGroup, group: async () => ({ people: [A, B, C], isAdmin: () => false }) },
      mode: { language: 'english' }, activity: { nameOf: () => '', ranking: () => [] }, coins, stones, people: { nameOf: () => '' }
    })
    return sent.map(({ text: said }) => said).join('\n')
  }
  return run
}

test('/lb shows everyone in every group, for whatever was asked', async () => {
  const run = setup()
  assert.equal(await run('/lb'), LINES.lbHow)
  assert.equal(await run('/leaderboard banana'), LINES.lbUnknown('banana'))
  assert.equal(await run('/lb hangman'), [LINES.lbTitle('hangman winners'), '🥇 Dev *5*', '🥈 Asha *2*', '🥉 Bo *1*', LINES.lbEveryone].join('\n'))
  assert.match(await run('/lb fuse'), /BOMB WINNERS\*\n🥇 Bo \*4\*/)
  assert.equal(await run('/lb zoom'), LINES.lbNobody('zoom'))
  assert.match(await run('/lb money'), /RICHEST\*\n🥇 Dev \*41,000\*\n🥈 Bo \*10,000\*\n🥉 Asha \*1,500\*/)
  assert.match(await run('/lb achievements'), /MOST STONES\*[\s\S]*Asha/)
  assert.match(await run('/lb wins'), /ALL GAME WINNERS\*\n🥇 (Dev|Bo) \*5\*\n🥈 (Dev|Bo) \*5\*\n🥉 Asha \*2\*/)
  assert.match(await run('/lb messages'), /BIGGEST YAPPERS\*\n🥇 Dev \*120\*\n🥈 Asha \*30\*/)
  assert.equal(await run('/lb bets'), LINES.lbFewBets(10))
  // It works in private too.
  assert.match(await run('/lb coins', false), /RICHEST\*\n🥇 Dev/)
})

test('/lb bets ranks by the part of their bets someone wins, once they made enough', async () => {
  const run = setup(stones => {
    for (const [ids, name, won, lost] of [[A, 'Asha', 30, 20], [B, 'Bo', 8, 4], [C, 'Cy', 9, 0], [D, 'Dev', 6, 4]]) {
      stones.mark('g', ids, name, 'betsWon', won)
      if (lost) stones.mark('g', ids, name, 'betsLost', lost)
    }
  })
  // Cy has won all of theirs, but nine are too few. With the same part won, more bets come first.
  const board = [LINES.lbTitle('best at betting'), '🥇 Bo *67%* (8 of 12)', '🥈 Asha *60%* (30 of 50)', '🥉 Dev *60%* (6 of 10)', LINES.lbBetsNote(10), LINES.lbEveryone].join('\n')
  for (const word of ['bets', 'bet', 'gamblers']) assert.equal(await run(`/lb ${word}`), board)
})
