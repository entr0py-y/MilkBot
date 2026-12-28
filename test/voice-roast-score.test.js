import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { readCommand, runCommand } from '../src/commands.js'
import { footballScores } from '../src/football.js'
import { createGemini } from '../src/gemini.js'
import { LINES } from '../src/voice.js'

const dir = mkdtempSync(path.join(tmpdir(), 'wa-say-'))
after(() => rmSync(dir, { recursive: true, force: true }))

function run(text, more = {}, request = {}) {
  const sent = []
  return runCommand({
    command: readCommand(text), request: { sender: ['1@lid'], quotedText: '', attachments: [], targets: [], quotedAuthor: [], ...request }, chatId: 'g',
    send: async content => { sent.push(content) }, chat: { isGroup: true, group: async () => ({ people: [['1@lid'], ['2@lid']], isAdmin: () => false }) },
    mode: { language: 'hinglish' }, coins: { balance: () => 40 }, activity: { ranking: () => [{ ids: ['1@lid'], count: 90 }, { ids: ['2@lid'], count: 7 }] }, ...more
  }).then(() => sent)
}

test('/say reads out the words, or the message it replies to, as a voice note', async () => {
  const wav = path.join(dir, 'a.wav')
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=d=1', wav])
  const read = []
  const speak = async ({ text }) => { read.push(text); return readFileSync(wav) }
  const [note] = await run('/say happy birthday bhai', { speak })
  assert.deepEqual([note.ptt, note.mimetype, note.audio.subarray(0, 4).toString()], [true, 'audio/ogg; codecs=opus', 'OggS'])
  await run('/tts', { speak }, { quotedText: 'the message above' })
  assert.deepEqual(read, ['happy birthday bhai', 'the message above'])
  assert.equal((await run('/say', { speak }))[0].text, LINES.sayHow)
  assert.equal((await run(`/say ${'a'.repeat(501)}`, { speak }))[0].text, LINES.sayLong(500))
  assert.equal(read.length, 2)
})

test('the second voice model takes over when the first has no limit left', async () => {
  const asked = []
  const gemini = createGemini({ interactions: { create: async ({ model }) => {
    asked.push(model)
    if (asked.length === 1) throw Object.assign(new Error('limit'), { status: 429 })
    return { output_audio: { data: Buffer.from('RIFF').toString('base64') } }
  } } })
  assert.equal((await gemini.speak({ text: 'hi' })).toString(), 'RIFF')
  assert.equal(new Set(asked).size, 2)
  const spent = createGemini({ interactions: { create: async () => { throw Object.assign(new Error('limit'), { status: 429 }) } } })
  await assert.rejects(spent.speak({ text: 'hi' }), error => error.status === 429)
})

test('/roast tags whoever it is about and tells the AI nothing that names them', async () => {
  const asked = []
  const roast = async request => { asked.push(request); return 'you type like you pay per letter' }
  const [sent] = await run('/roast @2 for being late', { roast }, { targets: ['2@lid'] })
  assert.deepEqual([sent.text, sent.mentions], ['@2 you type like you pay per letter', ['2@lid']])
  assert.deepEqual(asked[0], { facts: { coins: 40, messagesInThisGroup: 7, rankByMessages: '2 of 2' }, about: 'for being late', language: 'hinglish' })
  // With nobody tagged it's about whoever wrote the replied-to message, and without that, the sender.
  assert.deepEqual((await run('/roast', { roast }, { quotedKey: {}, quotedAuthor: ['2@lid'], quotedText: 'i am the best' }))[0].mentions, ['2@lid'])
  assert.equal(asked[1].about, 'i am the best')
  assert.deepEqual((await run('/roast', { roast }))[0].mentions, ['1@lid'])
  assert.equal((await run('/roast @bot', { roast }, { tagsMe: true }))[0].text, LINES.roastMe)
  assert.equal(asked.length, 3)
})

const event = (id, at, state, home, away, more = {}) => ({
  id, date: new Date(at).toISOString(),
  status: { type: { state, name: more.status ?? (state === 'pre' ? 'STATUS_SCHEDULED' : 'STATUS_X'), shortDetail: more.detail ?? (state === 'in' ? "67'" : 'FT') } },
  competitions: [{ altGameNote: more.league, competitors: [
    { homeAway: 'home', score: more.home ?? '2', team: { displayName: home, shortDisplayName: home, abbreviation: home.slice(0, 3).toUpperCase() } },
    { homeAway: 'away', score: more.away ?? '1', team: { displayName: away, shortDisplayName: away } }
  ] }]
})

test('/score shows what is on, one league or one team', async () => {
  const now = Date.parse('2026-12-28T18:00:00Z'), day = 24 * 60 * 60_000
  const boards = {
    'eng.1': [event('1', now - 3600_000, 'post', 'Arsenal', 'Chelsea'), event('2', now - 1800_000, 'in', 'Everton', 'Manchester City')],
    'esp.1': [event('4', now + 5 * day, 'pre', 'Atlético Madrid', 'Barcelona')],
    'uefa.champions': [event('8', now - 19 * day, 'post', 'Barcelona', 'Real Madrid')],
    all: [event('1', now - 3600_000, 'post', 'Arsenal', 'Chelsea'), event('5', now + 3600_000, 'pre', 'Porto', 'Braga', { league: 'Liga Portugal' })],
    // Only the list for that day has these.
    'all 20270102': [event('3', now + 5 * day, 'pre', 'Leeds', 'Arsenal'), event('6', now + 5 * day, 'pre', 'Arsenal U21', 'Wycombe', { league: 'EFL Trophy' }), event('7', now + 2 * day, 'pre', 'Arsenal', 'Chelsea', { league: "Women's Super League" })]
  }
  const ids = { 'eng.1': '700', 'esp.1': '740' }
  const asked = []
  const fetchImpl = async url => {
    const [, slug, date] = /soccer\/([^/]+)\/scoreboard(?:\?dates=(\d+))?/.exec(url)
    asked.push(slug)
    const key = date ? `all ${date}` : slug
    return { ok: true, json: async () => ({ leagues: [{ id: ids[slug] }], events: (boards[key] ?? []).map(each => ({ ...each, uid: `s:600~l:${ids[slug] ?? (each.id === '1' ? '700' : '999')}~e:${each.id}` })) }) }
  }
  const scores = text => footballScores(text, { fetchImpl, now: () => now })

  const today = await scores('')
  // The live one first, every match once, and nothing that's days away.
  assert.match(today, /^\*Premier League\*\n🔴 Everton \*2-1\* Manchester City · 67'\nArsenal \*2-1\* Chelsea · FT$/)
  // Smaller leagues are only listed when the big ones have nothing at all.
  const small = await footballScores('', { now: () => now, fetchImpl: async url => ({ ok: true, json: async () => ({ events: url.includes('/all/') ? boards.all.slice(1) : [] }) }) })
  assert.match(small, /^\*Liga Portugal\*\nPorto v Braga · /)
  asked.length = 0
  assert.match(await scores('EPL'), /Arsenal \*2-1\* Chelsea/)
  assert.deepEqual(asked, ['eng.1'])
  // A team: its last result and what's next, from the days around now. Not its youth side, and not a result from weeks ago.
  const arsenal = await scores('arsenal')
  assert.match(arsenal, /Chelsea · FT/)
  assert.match(arsenal, /Leeds v Arsenal/)
  assert.doesNotMatch(arsenal, /U21|Wycombe|Women/)
  assert.match(await scores('barca'), /^\*La Liga\*\nAtlético Madrid v Barcelona[^\n]*$/)
  assert.match(await scores('atletico'), /Atlético Madrid v/)
  assert.match(await scores('man city'), /Everton \*2-1\* Manchester City/)
  assert.equal(await scores('nobody fc'), '')
  // An old result on a league's board says its day.
  assert.match(await scores('ucl'), /Barcelona \*2-1\* Real Madrid · FT, 9 Dec/)
  // A board that fails is left out. Only when all of them do is it said.
  const some = await footballScores('arsenal', { now: () => now, fetchImpl: async url => url.includes('eng.1') ? fetchImpl(url) : { ok: false, status: 500 } })
  assert.match(some, /Arsenal/)
  await assert.rejects(footballScores('', { fetchImpl: async () => ({ ok: false, status: 500 }) }), /500/)

  assert.equal((await run('/score', { scores: async () => { throw new Error('down') } }))[0].text, LINES.scoreDown)
  assert.equal((await run('/football xyz', { scores: async () => '' }))[0].text, LINES.scoreNone('xyz'))
  assert.equal((await run('/score', { scores: async () => '*La Liga*\nx' }))[0].text, '⚽ *La Liga*\nx')
})
