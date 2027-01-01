import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { createPortal, createPost, inviteOf } from '../src/portal.js'
import { createState } from '../src/state.js'
import { LINES } from '../src/voice.js'

const dir = mkdtempSync(path.join(tmpdir(), 'portal-test-'))
after(() => rmSync(dir, { recursive: true, force: true }))
Object.assign(process.env, { LIVE_TOKEN: 'only-for-tests', KV_REST_API_URL: 'https://redis.test', KV_REST_API_TOKEN: 'x' })
const { forgetAll } = await import('../site/api/_limit.js'), { default: stats } = await import('../site/api/stats.js')
const { default: mod } = await import('../site/api/mod.js'), { default: inbox } = await import('../site/api/inbox.js')
const LINK = 'https://chat.whatsapp.com/AbCdEfGhIjKlMnOpQrStUv'

/** As much of Redis as the page uses. */
function fakeRedis() {
  const data = new Map()
  const run = ([name, key, ...rest]) => {
    if (name === 'SET') { data.set(key, rest[0]); return 'OK' }
    if (name === 'GETDEL') { const value = data.get(key) ?? null; data.delete(key); return value }
    if (name === 'INCR') { data.set(key, (data.get(key) ?? 0) + 1); return data.get(key) }
    if (name === 'RPUSH') { data.set(key, [...data.get(key) ?? [], rest[0]]); return data.get(key).length }
    if (name === 'LPOP') { const list = data.get(key); if (!list?.length) return null; return list.splice(0, Number(rest[0])) }
    if (name === 'LTRIM' || name === 'EXPIRE') return 1
    throw new Error(`no ${name}`)
  }
  return { data, fetch: async (url, { body }) => { const said = JSON.parse(body); return Response.json(String(url).endsWith('/pipeline') ? said.map(command => ({ result: run(command) })) : { result: run(said) }) } }
}

/** The page's server, a bot, and a browser, as far as they matter here. */
function setup(t, { load, inside = [{ jid: '1@g.us', name: 'Core', people: 5 }, { jid: '2@g.us', name: 'Other', people: 9 }], whatsapp = {} } = {}) {
  forgetAll()
  const redis = fakeRedis(), clock = { time: Date.now() }, texts = [], said = [], left = []
  t.mock.method(globalThis, 'fetch', redis.fetch)
  const call = async (handler, body, headers = {}) => {
    const out = {}
    const response = { setHeader() {}, status(code) { out.code = code; return this }, json(json) { out.body = json; return this } }
    await handler({ method: 'POST', headers: { 'content-type': 'application/json', 'x-real-ip': '1.1.1.1', ...headers }, body: JSON.parse(JSON.stringify(body)) }, response)
    return out
  }
  const state = createState(path.join(dir, `${Math.random()}.json`))
  state.addGroup('1@g.us', 'Core')
  const portal = createPortal({
    url: 'https://page.test/api/push', token: 'only-for-tests', state, load, now: () => clock.time, nameOf: ids => ids.includes('911234567890@s.whatsapp.net') ? 'Asha' : '',
    post: async (url, token, body) => { assert.equal(url, 'https://page.test/api/inbox'); const { code, body: json } = await call(inbox, body, { authorization: `Bearer ${token}` }); assert.equal(code, 200); return json },
    whatsapp: {
      sendCode: async text => { texts.push(text); return true }, groups: async () => inside, members: async () => [], hello: async (jid, text) => { said.push([jid, text]) },
      inviteInfo: async () => ({ jid: '3@g.us', name: 'New one' }), join: async () => { inside.push({ jid: '3@g.us', name: 'New one', people: 3 }); return '3@g.us' },
      findNumber: async number => number === '911234567890' ? `${number}@s.whatsapp.net` : null, allIds: async jid => [jid, 'asha@lid'], leaveBehind: jid => left.push(jid), forgetTalk() {}, ...whatsapp
    }
  })
  /** What a browser gets for something, after the bot had its turn. */
  const ask = async (body, headers) => {
    const handed = await call(mod, body, headers)
    if (handed.code !== 200) return { ...handed.body, code: handed.code }
    await portal.tick(); await portal.tick()
    return { ...(await call(mod, { do: 'reply', id: handed.body.id })).body.reply, ticket: handed.body.ticket }
  }
  const codeIn = () => texts.at(-1).match(/\d{6}/)[0]
  const signIn = async () => { const { ticket } = await ask({ do: 'code' }); return (await ask({ do: 'login', ticket, code: codeIn() })).session }
  return { redis, clock, texts, said, left, call, state, portal, ask, codeIn, signIn }
}

test('a code goes to the owner, and works once, in the browser that asked', async t => {
  const { ask, texts, codeIn, clock } = setup(t)
  const mine = await ask({ do: 'code' })
  assert.equal(mine.ok, true)
  assert.equal(texts[0], LINES.portalCode(codeIn()))
  const code = codeIn()
  clock.time += 40_000
  // Someone else's browser can't use it, and asking for one doesn't stop it.
  const theirs = await ask({ do: 'code' }, { 'x-real-ip': '2.2.2.2' })
  assert.equal((await ask({ do: 'login', ticket: theirs.ticket, code })).ok, code === codeIn())
  const { session } = await ask({ do: 'login', ticket: mine.ticket, code })
  assert.equal((await ask({ do: 'list', session })).groups[0].name, 'Core')
  assert.match((await ask({ do: 'login', ticket: mine.ticket, code })).error, /ran out/)
})

test('guessing, waiting too long and asking too often get nowhere', async t => {
  const { ask, codeIn, clock, texts, redis } = setup(t)
  const { ticket } = await ask({ do: 'code' }), code = codeIn(), wrong = code === '000000' ? '111111' : '000000'
  for (let i = 0; i < 4; i++) assert.match((await ask({ do: 'login', ticket, code: wrong })).error, /Wrong code/)
  assert.match((await ask({ do: 'login', ticket, code: wrong })).error, /Too many wrong/)
  assert.equal((await ask({ do: 'login', ticket, code })).ok, false)
  assert.match((await ask({ do: 'code' })).error, /half a minute/)
  assert.equal(texts.length, 1)
  clock.time += 60_000
  const late = await ask({ do: 'code' })
  clock.time += 5 * 60_000 + 1
  assert.match((await ask({ do: 'login', ticket: late.ticket, code: codeIn() })).error, /ran out/)
  await ask({ do: 'code' })
  const refused = await ask({ do: 'code' })
  assert.deepEqual([refused.code, /\/mod/.test(refused.error)], [429, true])
  // From many places at once there is still only so much in a day.
  let last
  for (let i = 0; i < 20; i++) last = await ask({ do: 'code' }, { 'x-real-ip': `3.3.3.${i}` })
  assert.equal(last.code, 429)
  assert.ok(texts.length <= 3)
  assert.ok(redis.data.get('milkbot:mod:codes') <= 20)
})

test('the link from /mod signs in once, however many codes strangers used up', async t => {
  const { ask, portal, clock, texts } = setup(t), tokenIn = link => /^https:\/\/page\.test\/#mod=([\w.-]+)$/.exec(link)[1]
  for (let i = 0; i < 30; i++) { clock.time += 31_000; await ask({ do: 'code' }, { 'x-real-ip': `4.4.4.${i}` }) }
  assert.ok(texts.length <= 6)
  const link = tokenIn(portal.link()), { session } = await ask({ do: 'link', link })
  assert.equal((await ask({ do: 'list', session })).groups.length, 1)
  assert.match((await ask({ do: 'link', link })).error, /used already/)
  // Only the newest one works, not a made up one, and not for long. A link isn't a session either.
  const old = tokenIn(portal.link()), fresh = tokenIn(portal.link())
  assert.equal((await ask({ do: 'link', link: old })).ok, false)
  for (const bad of [undefined, 'x', `${fresh.slice(0, -4)}AAAA`]) assert.equal((await ask({ do: 'link', link: bad })).code, 401)
  assert.equal((await ask({ do: 'list', session: fresh })).signedOut, true)
  clock.time += 10 * 60_000 + 1
  assert.match((await ask({ do: 'link', link: fresh })).error, /ran out/)
})

test('a flood is turned away before the database hears of it', async t => {
  const { call, redis } = setup(t)
  let asked = 0
  t.mock.method(globalThis, 'fetch', async (...about) => { asked++; return redis.fetch(...about) })
  const { body: { id } } = await call(mod, { do: 'code' })
  asked = 0
  let last
  for (let i = 0; i < 300; i++) last = await call(mod, { do: 'reply', id }, { 'x-real-ip': `5.5.${i}.1` })
  assert.deepEqual([last.code, asked], [429, 100])
  asked = 0
  for (let i = 0; i < 300; i++) last = await call(mod, { do: 'code' }, { 'x-real-ip': `6.6.${i}.1` })
  assert.equal(last.code, 429)
  assert.ok(asked <= 60, `${asked}`)
  asked = 0
  for (let i = 0; i < 300; i++) last = await call(mod, { do: 'nothing' }, { 'x-real-ip': '7.7.7.7' })
  assert.deepEqual([last.code, asked], [429, 0])
  // The public page: one lookup for everyone, and none for made up addresses.
  redis.data.set('milkbot:live', '{"boards":{},"players":{"a":1}}')
  const see = async query => { const out = {}; await stats({ query }, { setHeader() {}, status(code) { out.code = code; return this }, json(json) { out.body = json; return this } }); return out }
  t.mock.method(globalThis, 'fetch', async (url, { body }) => { asked++; return Response.json({ result: JSON.parse(body)[0] === 'GET' ? redis.data.get('milkbot:live') : null }) })
  for (let i = 0; i < 50; i++) assert.deepEqual((await see({})).body, { boards: {} })
  assert.equal(asked, 1)
  assert.equal((await see({ a: '1' })).code, 404)
  assert.equal(asked, 1)
})

test('without a sign-in from the bot nothing is even passed on', async t => {
  const { call, ask, signIn, redis, clock, portal } = setup(t)
  const queue = () => redis.data.get('milkbot:mod:asks')?.length ?? 0
  const session = await signIn(), [sid, until, signature] = session.split('.')
  for (const bad of [undefined, '', 'x', {}, `${sid}.${Number(until) + 1}.${signature}`, `${sid}.${until}.${'A'.repeat(43)}`, `${sid}.${until}`]) {
    const { code, body } = await call(mod, { do: 'list', session: bad })
    assert.deepEqual([code, body.signedOut, queue()], [401, true, 0])
  }
  for (const body of [{ do: 'reply', id: 'x' }, { do: '__proto__', session }, { do: 'constructor', session }, { do: 'code' }]) if (body.do !== 'code') assert.equal((await call(mod, body)).code, 400)
  assert.equal((await call(mod, { do: 'code' }, { 'content-type': 'text/plain' })).code, 415)
  assert.equal((await call(inbox, { replies: [] }, { authorization: 'Bearer nope' })).code, 401)
  // A session the bot doesn't know, even a well signed one, is worth nothing there.
  assert.equal((await portal.answer({ do: 'list', sid: 'made-up' })).signedOut, true)
  clock.time += 60 * 60_000 + 1
  assert.equal((await ask({ do: 'list', session })).signedOut, true)
  const next = await signIn()
  assert.equal((await ask({ do: 'logout', session: next })).ok, true)
  assert.equal((await ask({ do: 'list', session: next })).signedOut, true)
})

test('groups: listed, set up, turned off and on', async t => {
  const { ask, signIn, state, said, left } = setup(t), session = await signIn()
  const list = await ask({ do: 'list', session })
  assert.deepEqual(list.groups, [{ jid: '1@g.us', name: 'Core', people: 5, language: 'english', ai: true, weeb: false, everyone: false, welcome: false, newyear: true, isGone: false }])
  assert.deepEqual(list.others, [{ jid: '2@g.us', name: 'Other', people: 9 }])
  for (const [name, value] of [['ai', 'off'], ['everyone', 'on'], ['weeb', 'on'], ['welcome', 'on'], ['newyear', 'off'], ['language', 'hinglish']]) assert.equal((await ask({ do: 'mode', session, jid: '1@g.us', name, value })).ok, true, name)
  assert.deepEqual([state.isAiOn('1@g.us'), state.isOpen('1@g.us'), state.isWeeb('1@g.us'), state.welcomeOf('1@g.us').on, state.recapOf('1@g.us').off, state.languageOf('1@g.us')], [false, true, true, true, true, 'hinglish'])
  for (const [name, value] of [['ai', 'hinglish'], ['language', 'on'], ['constructor', 'on'], ['cards', 'on'], ['ai', 'maybe']]) assert.equal((await ask({ do: 'mode', session, jid: '1@g.us', name, value })).ok, false, name)
  // Only in groups that are registered, and only on in ones it's really in.
  assert.equal((await ask({ do: 'mode', session, jid: '2@g.us', name: 'ai', value: 'off' })).ok, false)
  assert.equal((await ask({ do: 'on', session, jid: '9@g.us' })).ok, false)
  assert.deepEqual((await ask({ do: 'off', session, jid: '1@g.us' })).other, { jid: '1@g.us', name: 'Core', people: 5 })
  assert.deepEqual([state.isGroupOn('1@g.us'), left], [false, ['1@g.us']])
  assert.equal((await ask({ do: 'on', session, jid: '2@g.us', hello: true })).group.name, 'Other')
  assert.equal((await ask({ do: 'on', session, jid: '1@g.us', hello: false })).group.ai, true)
  assert.deepEqual(said, [['2@g.us', LINES.intro('english', true)]])
})

test('joining with a link registers the group, and says why when it does not work', async t => {
  const refused = status => Object.assign(new Error('x'), { output: { statusCode: status } })
  let joining = null, wait = false
  const inside = []
  const { ask, signIn, state } = setup(t, { inside, whatsapp: { join: async () => { if (joining) throw joining; if (!wait) inside.push({ jid: '3@g.us', name: 'New one', people: 3 }) } } }), session = await signIn()
  const join = link => ask({ do: 'join', session, link, hello: true })
  assert.match((await join('https://evil.example/AbCdEfGhIjKlMnOpQrStUv')).error, /not a group link/)
  joining = refused(410)
  assert.match((await join(LINK)).error, /new one/)
  joining = null; wait = true
  assert.equal((await join(LINK)).waiting, 'New one')
  assert.equal(state.isGroupOn('3@g.us'), false)
  wait = false
  assert.equal((await join(LINK)).group.name, 'New one')
  assert.equal(state.isGroupOn('3@g.us'), true)
  assert.equal((await join(LINK)).wasIn, true)
  inside.length = 0; wait = true
  for (let i = 0; i < 2; i++) await ask({ do: 'join', session, link: LINK })
})

test('a group link is read in every way people paste it', () => {
  for (const link of [LINK, `${LINK}?mode=ems_copy_t`, `join us ${LINK} bro`, LINK.replace('https://', ''), LINK.replace('.com/', '.com/invite/')]) assert.equal(inviteOf(link), 'AbCdEfGhIjKlMnOpQrStUv', link)
  for (const link of ['', null, 'chat.whatsapp.com/', 'https://evil.example/?x=chat.whatsapp.com', 'https://notchat.whatsapp.com/AbCdEfGhIjKlMnOpQrStUv']) assert.equal(inviteOf(link), null, link)
})

test('people go on and off the list by number', async t => {
  const { ask, signIn, state } = setup(t), session = await signIn()
  assert.match((await ask({ do: 'addPerson', session, number: '123' })).error, /country code/)
  assert.match((await ask({ do: 'addPerson', session, number: '+1 555 000 1111' })).error, /isn't on WhatsApp/)
  const { person, had } = await ask({ do: 'addPerson', session, number: '+91 12345 67890' })
  assert.deepEqual([person.name, person.number, had], ['Asha', '+911234567890', false])
  assert.equal(state.isRegistered(['asha@lid']), true)
  assert.equal((await ask({ do: 'addPerson', session, number: '911234567890' })).had, true)
  assert.deepEqual((await ask({ do: 'list', session })).people, [person])
  assert.equal((await ask({ do: 'removePerson', session, key: 'nobody' })).ok, false)
  assert.equal((await ask({ do: 'removePerson', session, key: person.key })).ok, true)
  assert.equal(state.isRegistered(['asha@lid']), false)
})

test('what waited too long is not done, and answers survive a bad connection', async t => {
  const { call, signIn, portal, redis, state } = setup(t), session = await signIn()
  await call(mod, { do: 'off', session, jid: '1@g.us' })
  const queue = redis.data.get('milkbot:mod:asks')
  queue[0] = JSON.stringify({ ...JSON.parse(queue[0]), at: Date.now() - 61_000 })
  assert.equal(await portal.tick(), false)
  assert.equal(state.isGroupOn('1@g.us'), true)
  const { body: { id } } = await call(mod, { do: 'list', session })
  await portal.tick()
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('offline') })
  await assert.rejects(portal.tick())
  t.mock.method(globalThis, 'fetch', redis.fetch)
  assert.equal(portal.pause(), 0)
  await portal.tick()
  assert.equal((await call(mod, { do: 'reply', id })).body.reply.ok, true)
  assert.equal(portal.pause(), 1200)
})

test('asking the page keeps one connection open', async t => {
  let connections = 0
  const server = createServer((request, response) => { request.resume().on('end', () => { response.writeHead(request.headers.authorization === 'Bearer t' ? 200 : 401); response.end('{"asks":[]}') }) }).on('connection', () => { connections++ })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections(); server.close() })
  const post = createPost(), url = `http://127.0.0.1:${server.address().port}/api/inbox`
  for (let i = 0; i < 3; i++) assert.deepEqual(await post(url, 't', { replies: [] }), { asks: [] })
  assert.equal(connections, 1)
  await assert.rejects(post(url, 'wrong', {}), /401/)
})

test('the page shows how loaded the bot is, and looking at it is not doing something', async t => {
  let level = 12
  const { ask, signIn, clock, portal } = setup(t, { load: () => ({ level, cause: 'waiting' }) }), session = await signIn()
  assert.equal((await ask({ do: 'list', session })).load.level, 12)
  level = 88
  assert.deepEqual((await ask({ do: 'load', session })).load, { level: 88, cause: 'waiting' })
  assert.equal((await ask({ do: 'load' })).signedOut, true)
  // The bot doesn't hurry for it, as it would all day long otherwise.
  clock.time += 61_000
  await ask({ do: 'load', session })
  assert.equal(portal.pause(), 3000)
  // Left open, it still ends after an hour.
  for (let i = 0; i < 6; i++) { clock.time += 10 * 60_000; await ask({ do: 'load', session }) }
  assert.equal((await ask({ do: 'load', session })).signedOut, true)
  // A bot from before this says nothing about it.
  const old = setup(t), other = await old.signIn()
  assert.equal((await old.ask({ do: 'list', session: other })).load, null)
})
