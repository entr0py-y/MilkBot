import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { createCoins } from '../src/coins.js'
import { batteryLevel, boardOf, createLive, pagesOf, snapshotOf } from '../src/live.js'
import { createStones } from '../src/stones.js'
import { openStore } from '../src/store.js'
import { nextDraw } from '../src/lottery.js'
import { RANKS as SITE_RANKS } from '../site/common.js'
import { RANKS, rankOf } from '../src/xp.js'

const rankName = xp => rankOf(xp).name
const dir = mkdtempSync(path.join(tmpdir(), 'live-test-'))
after(() => rmSync(dir, { recursive: true, force: true }))

test('the snapshot goes to the page with the secret, and nothing happens without one', async () => {
  const posted = []
  const post = async (url, options) => { posted.push({ url, ...options }); return { ok: true } }
  const live = createLive({ url: 'https://page/api/push', token: 's3cret', snapshot: () => ({ at: 1 }), post, repeat: () => ({}) })
  assert.equal(await live.push({ stopped: true }), true)
  assert.deepEqual([posted[0].headers.authorization, JSON.parse(posted[0].body)], ['Bearer s3cret', { at: 1, stopped: true }])
  const off = createLive({ snapshot: () => ({}), post })
  assert.deepEqual([off.isOn, await off.push()], [false, false])
  const broken = createLive({ url: 'u', token: 't', snapshot: () => ({}), post: async () => { throw new Error('offline') } })
  assert.equal(await broken.push(), false)
})

test('boards keep names and counts, never ids', () => {
  const rows = boardOf([{ name: '*Asha*', ids: ['91@s.whatsapp.net'], count: 5, games: { flag: 5 } }, { name: '', ids: ['b@lid'], count: 2 }], ids => ids[0] === 'b@lid' ? 'Ben' : '')
  assert.deepEqual(rows, [{ name: 'Asha', count: 5 }, { name: 'Ben', count: 2 }])
  assert.doesNotMatch(JSON.stringify(rows), /@/)
})

test('a whole snapshot has no ids or group names in it', () => {
  const person = { name: 'Asha', ids: ['91@s.whatsapp.net', 'a@lid'] }
  const snapshot = snapshotOf({
    now: new Date('2026-12-29T13:00').getTime(), bot: { online: true },
    stones: { nameOf: () => 'Asha', totals: () => ({ active: [person.ids] }), ranking: () => [{ ...person, count: 4 }], winsRanking: () => [{ ...person, total: 7, games: { flag: 7 } }], countRanking: () => [{ ...person, count: 99 }], gameRanking: (_, game) => game === 'flag' ? [{ ...person, count: 7 }] : [] },
    coins: { totals: () => ({ coins: 500, active: [] }), ranking: () => [{ ids: person.ids, coins: 500 }] },
    usage: { totals: () => ({ users: 1, commands: 10, today: 2, sent: 30, chats: 4, stickers: 5, songs: 1, since: '2026-12-28' }), counts: () => ({ flag: 6, help: 4 }) },
    poke: { players: () => [], ranking: () => [{ ...person, badges: 2, caught: 12, level: 18 }] },
    lottery: { overview: () => ({ pot: 120, biggest: 120, tickets: 4, people: 2 }) },
    trouble: { list: () => [{ what: '/flac', count: 2, at: 5, reason: 'secret group name', isFixed: true }] }
  })
  assert.deepEqual(snapshot.boards.coins, [{ name: 'Asha', count: 500 }])
  assert.deepEqual(snapshot.boards.poke, [{ name: 'Asha', count: 2, caught: 12, level: 18 }])
  assert.deepEqual(Object.keys(snapshot.boards.games), ['flag'])
  assert.equal(snapshot.lottery.drawAt, new Date('2027-01-03T22:00').getTime())
  assert.deepEqual(snapshot.problems, [{ what: '/flac', count: 2, at: 5, isFixed: true }])
  assert.doesNotMatch(JSON.stringify(snapshot), /@|secret group/)
})

test('the next draw is the coming sunday at 10 pm', () => {
  const at = text => new Date(text).getTime()
  assert.equal(nextDraw(at('2027-01-03T21:59')), at('2027-01-03T22:00'))
  assert.equal(nextDraw(at('2027-01-03T22:00')), at('2027-01-10T22:00'))
})

// The page shows no bet limits, so the bot's are left out.
test('the page knows the same ranks as the bot', () => assert.deepEqual(SITE_RANKS, RANKS.map(({ bet, ...rank }) => rank)))

test('the battery is read where Android allows it', () => {
  const file = path.join(dir, 'capacity')
  writeFileSync(file, '73\n')
  assert.deepEqual([batteryLevel(file), batteryLevel(path.join(dir, 'none'))], [73, null])
})

test('a change goes out right away, drift waits for the minute, and failures back off', async () => {
  let time = 0, ok = true
  const sent = [], state = { bot: { online: true, memoryMb: 100, startedAt: 1 }, boards: { coins: [], messages: [] }, totals: { commands: 1 } }
  const live = createLive({ url: 'u', token: 't', now: () => time, repeat: () => ({}), snapshot: () => structuredClone({ at: time, ...state }), post: async (_, { body }) => { sent.push(JSON.parse(body)); return { ok } } })
  assert.equal(await live.tick(), true)
  time = 3000
  state.bot.memoryMb = 140; state.bot.startedAt = 2; state.boards.messages = [{ name: 'Asha', count: 9 }]
  assert.equal(await live.tick(), false)
  state.totals.commands = 2
  assert.equal(await live.tick(), true)
  time = 62_000
  assert.equal(await live.tick(), false)
  time = 63_000
  assert.equal(await live.tick(), true)
  ok = false
  state.totals.commands = 3
  assert.equal(await live.tick(), false)
  ok = true
  time += 3000
  assert.equal(await live.tick(), false)
  assert.equal(sent.length, 4)
  time += 30_000
  assert.equal(await live.tick(), true)
  // After saying it stopped, it stays quiet.
  await live.push({ stopped: true })
  state.totals.commands = 4
  time += 120_000
  assert.equal(await live.tick(), false)
  assert.equal(sent.at(-1).stopped, true)
})

test('only people who got a link have a page, and it has no ids in it', () => {
  const stones = createStones({ store: openStore(path.join(dir, 'pages-stones.json')) }), coins = createCoins(path.join(dir, 'pages-coins.json'))
  stones.mark('g@g.us', ['91@s.whatsapp.net'], 'Asha', 'messages', 300)
  stones.mark('g@g.us', ['b@lid'], 'Ben', 'messages', 90)
  const code = stones.pageOf(['91@s.whatsapp.net'], 'Asha')
  assert.match(code, /^[\w-]{12}$/)
  assert.equal(stones.pageOf(['91@s.whatsapp.net']), code)
  const pages = pagesOf({ stones, coins })
  assert.deepEqual(Object.keys(pages), [code])
  assert.deepEqual([pages[code].name, pages[code].xp >= 300, pages[code].place, pages[code].rank.name], ['Asha', true, 1, rankName(pages[code].xp)])
  assert.doesNotMatch(JSON.stringify(Object.values(pages)), /@|91/)
})

test('the page server lists nobody, and gives one page only for its code', async t => {
  const stored = { at: 1, receivedAt: 2, boards: {}, players: { abcdefghijkl: { name: 'Asha' }, mnopqrstuvwx: { name: 'Ben' } } }
  t.mock.method(globalThis, 'fetch', async () => Response.json({ result: JSON.stringify(stored) }))
  const call = async (handler, query = {}) => {
    const out = {}
    const response = { setHeader() {}, status(code) { out.code = code; return this }, json(body) { out.body = body; return this } }
    await handler({ query }, response)
    return out
  }
  const { default: stats } = await import('../site/api/stats.js'), { default: player } = await import('../site/api/player.js')
  assert.deepEqual((await call(stats)).body, { at: 1, receivedAt: 2, boards: {} })
  assert.deepEqual((await call(player, { id: 'abcdefghijkl' })).body, { player: { name: 'Asha' }, receivedAt: 2 })
  for (const id of ['', 'zzzzzzzzzzzz', '__proto__', 'constructor', 'abc']) assert.equal((await call(player, { id })).code, 404, id)
})
