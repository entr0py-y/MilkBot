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
const A = ['a@lid'], B = ['b@lid'], C = ['c@lid']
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
  stones.mark('g', A, 'Asha', 'claims')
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
  const pixels = async image => (await sharp(image).extract({ left: 76, top: 1270, width: 928, height: 130 }).raw().toBuffer())
  const [a, b, c] = await Promise.all([none, plain, three].map(pixels))
  assert.ok(!a.equals(b) && !b.equals(c))
  assert.equal((await sharp(three).metadata()).height, 1440)
})

function setup() {
  const stones = stonesOf(), coins = createCoins(path.join(dir, `${Math.random()}-coins.json`))
  coins.add('g', A, 50), coins.add('g', B, 900)
  stones.mark('g', A, 'Asha', 'words', 2), stones.mark('g', B, 'Bo', 'words'), stones.mark('g', B, 'Bo', 'bombWins', 4), stones.mark('g', A, 'Asha', 'claims')
  const run = async text => {
    const sent = []
    await runCommand({
      command: readCommand(text), request: { sender: A, name: 'Asha', quotedText: '', attachments: [], targets: [], quotedAuthor: [] }, chatId: 'g',
      send: async content => { sent.push(content) }, chat: { isGroup: true, group: async () => ({ people: [A, B, C], isAdmin: () => false }) },
      mode: { language: 'english' }, activity: { nameOf: (chat, ids) => ({ 'a@lid': 'Asha', 'b@lid': 'Bo' })[ids[0]] ?? '', ranking: () => [] }, coins, stones, people: { nameOf: () => '' }
    })
    return sent.map(({ text: said }) => said).join('\n')
  }
  return run
}

test('/lb shows the board that was asked for', async () => {
  const run = setup()
  assert.equal(await run('/lb'), LINES.lbHow)
  assert.equal(await run('/leaderboard banana'), LINES.lbUnknown('banana'))
  assert.match(await run('/lb hangman'), /HANGMAN WINNERS\*\n🥇 Asha \*2\*\n🥈 Bo \*1\*/)
  assert.match(await run('/lb fuse'), /BOMB WINNERS\*\n🥇 Bo \*4\*/)
  assert.equal(await run('/lb zoom'), LINES.lbNobody('zoom'))
  assert.match(await run('/lb money'), /RICHEST HERE\*\n1\. Bo \*1000\*\n2\. Asha \*150\*/)
  assert.match(await run('/lb achievements'), /MOST STONES\*\n1\. Asha: \*1\*/)
  assert.match(await run('/lb wins'), /ALL-GAME WINNERS[\s\S]*Bo — \*5\* wins/)
})
