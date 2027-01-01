import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createBackup } from '../src/backup.js'
import { createCoins } from '../src/coins.js'
import { readCommand } from '../src/commands.js'
import { matchResult, teamsNamed, upcomingMatches } from '../src/football.js'
import { createMatchBets, paysOf, resultMessage } from '../src/matchbets.js'
import { playCommands } from '../src/play.js'
import { openStore } from '../src/store.js'
import { help, isGamePage, LINES } from '../src/voice.js'

const HOUR = 60 * 60_000
const NOW = Date.parse('2026-12-29T12:00:00Z')
const priced = (home, draw, away) => [{ moneyline: { home: { close: { odds: home } }, away: { open: { odds: away } } }, drawOdds: { moneyLine: draw } }]
const event = (id, at, home, away, { odds = priced('+100', 250, '-125'), league = '700', status = 'STATUS_SCHEDULED' } = {}) => ({
  id, uid: `s:600~l:${league}~e:${id}`, date: new Date(at).toISOString(), status: { type: { state: 'pre', name: status } },
  competitions: [{ odds, competitors: [home, away].map((name, side) => ({ homeAway: side ? 'away' : 'home', team: { id: name, shortDisplayName: name, displayName: `${name} FC`, abbreviation: name.slice(0, 3).toUpperCase() } })) }]
})
const match = (id, home, away, { at = NOW + HOUR, odds = { home: 2, draw: 3.5, away: 4.1 } } = {}) => ({ id, at, league: 'Premier League', odds, home: { id: home, name: home, full: `${home} FC`, abbr: home.slice(0, 3) }, away: { id: away, name: away, full: `${away} FC`, abbr: away.slice(0, 3) } })

test('only big league matches with prices that have not started can be bet on, each once', async () => {
  const boards = {
    'eng.1': { leagues: [{ id: '700' }], events: [event('1', NOW + 2 * HOUR, 'Arsenal', 'Leeds'), event('2', NOW - HOUR, 'Fulham', 'Spurs'), event('3', NOW + HOUR, 'Hull', 'Everton', { odds: [null] })] },
    all: { events: [event('1', NOW + 2 * HOUR, 'Arsenal', 'Leeds'), event('4', NOW + HOUR, 'Kids', 'Others', { league: '999' }), event('5', NOW + HOUR, 'Gone', 'Away', { status: 'STATUS_POSTPONED' })] }
  }
  const asked = []
  const found = await upcomingMatches({ now: () => NOW, fetchImpl: async url => {
    asked.push(url)
    return { ok: true, json: async () => url.includes('/eng.1/') ? boards['eng.1'] : url.includes('/all/scoreboard') ? boards.all : {} }
  } })
  assert.deepEqual(found.map(({ id }) => id), ['1'])
  assert.deepEqual(found[0].odds, { home: 2, draw: 3.5, away: 1.8 })
  assert.ok(asked.some(url => url.endsWith('/all/scoreboard?dates=20261230')))
})

test('a team is found by its name, and a word many clubs share is not guessed', () => {
  const matches = [match('1', 'Man City', 'Leeds'), match('2', 'Man Utd', 'Real Sociedad'), match('3', 'Arsenal', 'Man City', { at: NOW + 9 * HOUR })]
  const found = asked => teamsNamed(matches, asked).map(({ team, match }) => `${team.name} ${match.id}`)
  assert.deepEqual(found('man city'), ['Man City 1'])
  assert.deepEqual(found('Arsenal FC'), ['Arsenal 3'])
  assert.deepEqual(found('socie'), ['Real Sociedad 2'])
  assert.deepEqual(found('man'), ['Man City 1', 'Man Utd 2'])
  assert.deepEqual([found('real'), found('city'), found('zzz'), found('')], [[], [], [], []])
})

test('a result comes from the score at the end, and a match that was called off has none', async () => {
  const of = (name, completed, home, away) => matchResult('7', { fetchImpl: async () => ({ ok: true, json: async () => ({ header: { competitions: [{
    status: { type: { name, completed, state: completed ? 'post' : 'in' } }, competitors: [{ homeAway: 'home', score: home }, { homeAway: 'away', score: away }] }] } }) }) })
  assert.deepEqual(await of('STATUS_FULL_TIME', true, '1', '3'), { result: 'away', score: '1-3' })
  // Penalties don't count.
  assert.deepEqual(await of('STATUS_FINAL_PEN', true, '2', '2'), { result: 'draw', score: '2-2' })
  assert.equal(await of('STATUS_FIRST_HALF', false, '1', '0'), null)
  assert.deepEqual(await of('STATUS_POSTPONED', false), { result: 'void' })
})

function setup() {
  const dir = mkdtempSync(path.join(tmpdir(), 'matchbets-'))
  let time = NOW
  const coins = createCoins(path.join(dir, 'coins.json')), fed = [], marks = [], results = new Map()
  const fixtures = [match('1', 'Arsenal', 'Leeds'), match('2', 'Everton', 'Spurs', { at: NOW + 2 * HOUR })]
  const make = () => createMatchBets({
    store: openStore(path.join(dir, 'matchbets.json')), coins, now: () => time,
    lottery: { feed: (chat, amount) => fed.push([chat, amount]) }, mark: (chat, ids, name, what) => marks.push(what),
    fixtures: async () => fixtures, result: async id => results.get(id) ?? null
  })
  return { dir, coins, fed, marks, results, fixtures, make, wait: ms => { time += ms }, done: () => rmSync(dir, { recursive: true, force: true }) }
}

test('a bet takes the stake, pays at the price it was made at, and is paid only once', async () => {
  const { dir, coins, fed, marks, results, fixtures, make, wait, done } = setup()
  try {
    const bets = make(), [first] = fixtures
    assert.equal(bets.place('g', ['a@lid'], 'A', first, 'away', 500).balance, 500)
    assert.equal(bets.place('other', ['a@lid'], 'A', first, 'home', 100).error, 'had')
    assert.equal(bets.place('g', ['b@lid'], 'B', first, 'home', 5000).error, 'poor')
    bets.place('g', ['b@lid'], 'B', first, 'home', 410)
    // The price moving afterwards changes nothing, and the bets are still there after a restart.
    first.odds.away = 1.1
    const later = make()
    wait(HOUR)
    assert.equal(later.place('g', ['c@lid'], 'C', first, 'home', 100).error, 'closed')
    results.set('1', { result: 'away', score: '0-1' })
    assert.deepEqual(await later.settle(), [], 'still being played')
    wait(2 * HOUR)
    const [report, ...more] = await later.settle()
    assert.equal(more.length, 0)
    assert.deepEqual([coins.balance('g', ['a@lid']), coins.balance('g', ['b@lid'])], [500 + paysOf(500, 4.1), 590])
    assert.equal(paysOf(500, 4.1), 2050)
    assert.deepEqual(fed, [['g', 102]])
    assert.deepEqual(marks, ['betsWon', 'lostCoins', 'betsLost'])
    const { text, mentions } = resultMessage(report)
    assert.match(text, /Arsenal \*0-1\* Leeds\n✅ @a gets \*2050\* 🪙\n❌ @b loses 410 🪙\n> 102 🪙/)
    assert.deepEqual(mentions, ['a@lid', 'b@lid'])
    assert.deepEqual([await later.settle(), await make().settle(), later.of(['a@lid'])], [[], [], []])
    // The stakes are part of the daily copy.
    assert.ok(createBackup({ data: dir }).make().content.includes('"matchbets"'))
  } finally { done() }
})

test('a match that is called off or never gets a result gives the stakes back', async () => {
  const { coins, fed, marks, results, fixtures, make, wait, done } = setup()
  try {
    const bets = make()
    bets.place('g', ['a@lid'], 'A', fixtures[0], 'draw', 300)
    bets.place('h', ['b@lid'], 'B', fixtures[1], 'home', 400)
    results.set('1', { result: 'void' })
    wait(4 * HOUR)
    const [off] = await bets.settle()
    assert.deepEqual([off.chat, off.isVoid, coins.balance('g', ['a@lid']), coins.balance('h', ['b@lid'])], ['g', true, 1000, 600])
    assert.match(resultMessage(off).text, /Arsenal v Leeds\*.*\n↩️ @a gets 300 🪙 back/)
    wait(3 * 240 * HOUR)
    assert.equal((await bets.settle())[0].isVoid, true)
    assert.deepEqual([coins.balance('h', ['b@lid']), fed, marks], [1000, [['g', 0], ['h', 0]], []])
  } finally { done() }
})

test('/match lists, bets on a win or a draw, and says what is wrong', async () => {
  const { coins, fixtures, make, done } = setup()
  try {
    const matchBets = make(), sent = []
    const run = async (args, sender = 'a@lid') => {
      sent.length = 0
      await playCommands({ request: { sender: [sender], name: 'A' }, args, chatId: 'g', say: async text => { sent.push(text) }, chat: { isGroup: true, group: async () => ({ people: [[sender]] }) }, coins, matchBets }).match()
      return sent.join('\n')
    }
    assert.equal(readCommand('/matches').name, 'match')
    assert.match(await run(''), /\*Arsenal\* 2x · draw 3\.5x · \*Leeds\* 4\.1x/)
    assert.match(await run('arsenal'), /ARSENAL|Arsenal v Leeds[\s\S]*`\/match arsenal draw 500`/)
    assert.equal(await run('500'), LINES.matchHow)
    assert.equal(await run('nobody 500'), LINES.matchNone('nobody'))
    assert.equal(await run('arsenal 9000'), LINES.betTooMuch(1000))
    assert.match(await run('arsenal 200'), /\*200\* 🪙 on Arsenal to beat Leeds\n> pays 400 at 2x[\s\S]*800 left/)
    assert.equal(await run('leeds 200'), LINES.matchHad({ stake: 200, home: 'Arsenal', away: 'Leeds' }))
    assert.match(await run('all spurs draw'), /\*800\* 🪙 on a draw in Everton v Spurs\n> pays 2800 at 3\.5x/)
    assert.match(await run(''), /your bets:\n> 200 on Arsenal, against Leeds\. pays 400\n> 800 on a draw, Everton v Spurs\. pays 2800/)
    assert.equal(await run('arsenal 100'), LINES.broke)
    assert.equal(coins.balance('g', ['a@lid']), 0)
    coins.add('g', ['c@lid'], 9000)
    assert.equal(await run('arsenal 5010', 'c@lid'), LINES.betMax(5000))
    fixtures.length = 0
  } finally { done() }
})

test('/help match explains it on a picture, and the coins page shows the command', () => {
  assert.ok(isGamePage('match') && isGamePage('matches'))
  assert.match(help(false, 'matchbet'), /\*⚽ MATCH BETS\*/)
  assert.match(help(false, 'coins'), /`\/match arsenal 500` bet on football/)
})
