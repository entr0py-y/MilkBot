import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createBot } from '../src/bot.js'
import { readCommand } from '../src/commands.js'
import { createGemini } from '../src/gemini.js'
import { createHealth } from '../src/health.js'
import { createTrouble, isBadMedia, isOffline, reasonOf } from '../src/trouble.js'
import { LINES } from '../src/voice.js'

const HOUR = 60 * 60_000
const settle = () => new Promise(resolve => setImmediate(resolve))

function setup({ data = {}, online = true } = {}) {
  const world = { time: 1e12, online, planned: [], heard: [], saves: 0 }
  const trouble = createTrouble({
    store: { data, save() { world.saves++; if (world.isFull) throw Object.assign(new Error('no space left'), { code: 'ENOSPC' }) } },
    say: async text => { if (world.online) world.heard.push(text); return world.online },
    now: () => world.time, later: act => { world.planned.push(act) }
  })
  /** Lets the message that's being put together go out. */
  const pass = async (ms = 20_000) => { world.time += ms; for (const act of world.planned.splice(0)) act(); await settle() }
  return { world, trouble, pass }
}

test('the owner hears about something that broke once, together with what else broke, and not every time', async () => {
  const { world, trouble, pass } = setup()
  trouble.failed('/pdf', new TypeError('x is not a function'), { where: 'Chill' })
  trouble.failed('/pdf', new TypeError('x is not a function'), { where: 'Chill' })
  trouble.failed('/qr', new Error('no'))
  await pass()
  assert.equal(world.heard.length, 1)
  assert.match(world.heard[0], /\*\/pdf\* in Chill, 2 times today\n> x is not a function\n\n\*\/qr\*\n> no$/)
  trouble.failed('/pdf', new Error('again'))
  await pass(5 * HOUR)
  assert.equal(world.heard.length, 1)
  trouble.failed('/pdf', new Error('still'))
  await pass(2 * HOUR)
  trouble.failed('/pdf', new Error('still'))
  await pass()
  assert.equal(world.heard.length, 2)
  // One error that passes several places is one problem.
  const one = new Error('once')
  for (let i = 0; i < 3; i++) trouble.failed('/new', one)
  assert.equal(trouble.list().find(({ what }) => what === '/new').count, 1)
})

test('links people send may be broken, so only several in a row are news', async () => {
  const { world, trouble, pass } = setup(), fail = () => trouble.failed('downloads', new Error('That post could not be downloaded.'), { needs: 3 })
  fail(); fail(); trouble.worked('downloads'); fail(); fail()
  await pass()
  assert.equal(world.heard.length, 0)
  fail()
  await pass()
  assert.match(world.heard[0], /\*downloads\*, 5 times today\n.*yt-dlp.*\n> That post/)
  // Without internet nobody is to blame, and it couldn't be said anyway.
  trouble.failed('internet', new Error('Connection Closed'), { needs: Infinity })
  await pass()
  assert.equal(world.heard.length, 1)
  assert.deepEqual(trouble.list().map(({ what }) => what).sort(), ['downloads', 'internet'])
})

test('a moment without internet is no news, but hours of it are', async () => {
  const { world, trouble, pass } = setup(), client = { interactions: { create: async () => { throw new Error('nobody should get here') } } }
  let error = null
  const gemini = { ...createGemini(client), chat: async () => { if (error) throw error; return 'ok' } }
  const handle = createBot({ gemini, state: { isOpen: () => true }, trouble })
  const ask = async times => { for (let i = 0; i < times; i++) await handle({ chatId: 'g', chat: { isGroup: true }, request: { prompt: 'hi', sender: ['a@lid'], quotedText: '', attachments: [] }, send: async () => {}, download: async () => {} }).catch(() => {}) }
  for (const message of ['fetch failed', 'The operation was aborted due to timeout']) {
    error = Object.assign(new Error(message), { statusCode: undefined })
    await ask(3)
    error = null
    await ask(1)
  }
  await pass()
  assert.equal(world.heard.length, 0)
  error = new Error('fetch failed')
  for (let i = 0; i < 6; i++) { error = new Error('fetch failed'); await ask(1) }
  await pass()
  assert.match(world.heard[0], /\*ai\*/)
})

test('what could not be said while offline is said later, also after a restart', async () => {
  const data = {}, { world, trouble, pass } = setup({ data, online: false })
  trouble.note('crash', 'i crashed')
  await pass()
  assert.deepEqual(world.heard, [])
  world.online = true
  await trouble.flush()
  assert.deepEqual(world.heard, ['i crashed'])
  await trouble.flush()
  trouble.note('crash', 'i crashed')
  await pass()
  assert.equal(world.heard.length, 1)
  // The last day is remembered, and nothing older.
  trouble.failed('/pdf', new Error('x'))
  const next = setup({ data: JSON.parse(JSON.stringify(data)) })
  assert.equal(next.trouble.list().length, 1)
  next.world.time += 25 * HOUR
  assert.equal(next.trouble.list().length, 0)
})

test('a full phone does not stop it from saying so', async () => {
  const { world, trouble, pass } = setup()
  world.isFull = true
  trouble.failed('saving', Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' }))
  await pass()
  assert.match(world.heard[0], /the phone is full/)
})

test('it says what to do about the AI, and gives no secrets or folders away', () => {
  assert.equal(reasonOf(new Error('{"error":{"code":429,"message":"You exceeded your quota.\\nPlease wait","status":"X"}}')), 'You exceeded your quota.')
  assert.equal(reasonOf(new Error("ENOENT: no such file, open '/data/data/com.termux/files/home/bot/data/x.json'")), "ENOENT: no such file, open 'a file'")
  assert.ok(!reasonOf(new Error('GET https://a.b/c?key=SECRET failed')).includes('SECRET'))
  assert.equal(reasonOf(undefined), 'no reason given')
  assert.ok(reasonOf(new Error('x'.repeat(999))).length <= 140)
  for (const message of ['Connection Closed', 'Timed Out', 'fetch failed']) assert.ok(isOffline(new Error(message)), message)
  assert.ok(!isOffline(new Error('x is not a function')))
  assert.ok(!isOffline(undefined))
})

test('the AI being down has its own advice', async () => {
  for (const [error, says] of [[{ status: 429, message: 'quota' }, /limit is used up/], [{ status: 403, message: 'no' }, /aistudio\.google\.com/], [{ status: 400, message: 'API key not valid' }, /aistudio\.google\.com/], [{ status: 500, message: 'oops' }, /\*ai\*, 2 times today\n> oops$/]]) {
    const { world, trouble, pass } = setup()
    for (let i = 0; i < 2; i++) trouble.failed('ai', Object.assign(new Error(error.message), error), { needs: 2 })
    await pass()
    assert.match(world.heard[0], says)
  }
})

const NOW = new Date('2026-12-28T12:00').getTime()
function healthOf(change = {}) {
  const { trouble } = setup()
  return createHealth({
    gemini: { test: async () => ({ main: { ok: true, ms: 1234 }, spare: { ok: true, ms: 900 } }) }, pace: { sentIn: minutes => minutes, isPaused: () => false }, trouble,
    update: { check: async () => null }, backup: { list: () => ['backup-2026-12-27.json', 'backup-2026-12-28.json'] }, account: async () => ({ since: NOW - 3 * HOUR, limitedUntil: 0, isWarned: false, isKnown: true }),
    version: async name => name === 'yt-dlp' ? '2026.12.08' : 'ffmpeg version 7', space: async () => 12.4e9, now: () => NOW, patience: 100, ...change
  })
}

test('/health looks at everything the bot needs, in a few short lines', async () => {
  const text = await healthOf()()
  assert.match(text, /✅ whatsapp: connected for 3h 0m, no warnings\n✅ ai: works, 1\.2s\n✅ backup ai: works, 0\.9s\n✅ downloads: yt-dlp from 8 Dec\n✅ stickers and sound: fine\n✅ storage: 12\.4 gb free\n✅ last backup: today\n✅ newest version/)
  assert.match(text, /1 this minute, 60 this hour, 1440 in a day/)
  assert.match(text, /nothing broke in the last day\n\nall good/)
  assert.ok(!/gemini|nemotron|nvidia/i.test(text))
  for (const line of text.split('\n')) assert.ok(line.length <= 60, line)
})

test('/health says what is wrong, and one check that hangs or fails does not hide the others', async () => {
  const { trouble } = setup()
  trouble.failed('downloads', new Error('That post could not be downloaded.'))
  trouble.failed('/pdf', new Error('oops'))
  trouble.worked('/pdf')
  const text = await healthOf({
    gemini: { test: async () => ({ main: { ok: false, status: 429 }, spare: null }) }, trouble, update: { check: async () => ({ title: 'New things' }) }, backup: { list: () => [] },
    account: async () => ({ since: NOW - HOUR, limitedUntil: NOW + 2 * HOUR }), version: async name => { if (name === 'yt-dlp') return '2026.06.01'; throw new Error('ENOENT') }, space: () => new Promise(() => {})
  })()
  assert.match(text, /⚠️ whatsapp: limited for 2h 0m more/)
  assert.match(text, /⚠️ ai: free limit is used up/)
  assert.ok(!text.includes('backup ai'))
  assert.match(text, /⚠️ downloads: yt-dlp is from 1 Jun, that's old/)
  assert.match(text, /⚠️ stickers and sound: ffmpeg is missing/)
  assert.match(text, /⚠️ space: can't tell, took too long/)
  assert.match(text, /⚠️ no backup yet/)
  assert.match(text, /⬆️ update waiting: New things/)
  assert.match(text, /⚠️ downloads, once, .*\n> That post could not be downloaded\./)
  assert.match(text, /✅ \/pdf, once, .*, works again/)
  assert.ok(!text.includes('all good'))
})

test('/health is only for the owner, in private', async () => {
  const ask = async (isOwner, isGroup) => {
    const sent = []
    await createBot({ gemini: {}, state: { isOpen: () => true } })({
      chatId: 'c', chat: { isGroup, health: async () => 'fine' }, request: { prompt: '/health', command: readCommand('/health'), isOwner, sender: ['a@lid'], quotedText: '', attachments: [] },
      send: async ({ text }) => { sent.push(text) }, download: async () => {}
    })
    return sent
  }
  assert.deepEqual(await ask(true, false), [LINES.healthWait, 'fine'])
  assert.deepEqual(await ask(true, true), [LINES.dmOnly])
  assert.deepEqual(await ask(false, false), [LINES.ownerOnly])
})

test('commands report what broke, but not what people sent wrong', async () => {
  const failed = [], worked = [], trouble = { failed: (what, error, { needs }) => failed.push([what, needs]), worked: what => worked.push(what) }
  let problem
  const handle = createBot({ gemini: {}, state: { isOpen: () => true, groups: () => [] }, trouble, fetchPost: async () => { if (problem) throw new Error(problem); return [{ kind: 'image', data: Buffer.alloc(3) }] } })
  const run = async (prompt, extra) => {
    const sent = []
    await handle({ chatId: 'c', chat: { isGroup: true }, request: { prompt, command: readCommand(prompt), isOwner: true, sender: ['a@lid'], quotedText: '', attachments: [], ...extra }, send: async content => { sent.push(content.text) }, download: async () => { throw new TypeError('odd') } })
    return sent
  }
  await run('/download https://a.b/c')
  assert.deepEqual([failed, worked], [[], ['downloads']])
  problem = 'That video is longer than 2 minutes. Send a shorter one.'
  assert.deepEqual(await run('/download https://a.b/c'), ['that video is longer than 2 minutes. send a shorter one.'])
  assert.deepEqual([failed, worked.length], [[], 2])
  problem = 'That post could not be downloaded.'
  await run('/download https://a.b/c')
  assert.deepEqual(failed, [['downloads', 3]])
  assert.equal(await run('/image', { attachments: [{ kind: 'sticker', bytes: 1 }] }).then(r => r[0]), LINES.failed)
  assert.deepEqual(failed.at(-1), ['/image', 1])
})

test('a slow owner DM does not send the same problem twice, and deleted or corrupt user media stays quiet', async () => {
  const world = { time: 1e12, planned: [], heard: [] }
  let finish
  const trouble = createTrouble({
    say: text => new Promise(resolve => { world.heard.push(text); finish = () => resolve(true) }),
    now: () => world.time, later: act => { world.planned.push(act) }
  })
  trouble.failed('ai', new Error('503'))
  world.time += 20_000
  const sending = world.planned.splice(0)[0]()
  // More failures arrive while the first DM is still on its way.
  trouble.failed('ai', new Error('503 again'))
  assert.equal(world.planned.length, 0)
  world.time += 3_000
  finish()
  await sending
  assert.equal(world.planned.length, 1)
  world.time += 20_000
  await world.planned.splice(0)[0]()
  assert.equal(world.heard.length, 1)
  assert.ok(isBadMedia(new Error('Media re-upload failed by device (NOT_FOUND)')))
  assert.ok(isBadMedia(new Error('Input buffer contains unsupported image format')))
  assert.ok(!isBadMedia(new Error('x is not a function')))
})
