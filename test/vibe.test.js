import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import test from 'node:test'
import { createBot } from '../src/bot.js'
import { readCommand } from '../src/commands.js'
import { createVibe, KEEP_MS, MOST_OPEN, QUIET_MS } from '../src/vibe.js'
import { LINES } from '../src/voice.js'

Object.assign(process.env, { LIVE_TOKEN: 'bot-secret', VIBE_TOKEN: 'mac-secret', VIBE_HOOK_URL: 'https://hook.test/x', VIBE_HOOK_SECRET: 'signing', KV_REST_API_URL: 'https://redis.test', KV_REST_API_TOKEN: 'x' })
const { default: handler } = await import('../site/api/vibe.js'), { forgetAll } = await import('../site/api/_limit.js')
const SHA = 'a'.repeat(40)

/** The site with a small Redis and a T3 Code that keeps what it gets, and a bot that uses them. */
function setup(t, { hookStatus = 202, results = ['installed'] } = {}) {
  forgetAll()
  const list = [], hooked = [], said = [], waiting = [], clock = { time: 1_000_000 }, installs = []
  let version = ''
  t.mock.method(globalThis, 'fetch', async (url, { body, headers }) => {
    if (String(url).startsWith('https://hook.test')) { hooked.push({ body, headers }); return new Response('{}', { status: hookStatus }) }
    const run = ([name, , value]) => name === 'RPUSH' ? list.push(value) : name === 'LPOP' ? (list.length ? list.splice(0, Number(value)) : null) : 1
    const asked = JSON.parse(body)
    return Response.json(String(url).endsWith('/pipeline') ? asked.map(command => ({ result: run(command) })) : { result: run(asked) })
  })
  const call = async (token, body) => {
    const out = {}
    await handler({ method: 'POST', headers: { authorization: `Bearer ${token}` }, body }, { setHeader() {}, status(code) { out.code = code; return this }, json(json) { out.body = json } })
    return out
  }
  const store = { data: {}, save() { this.saved = JSON.stringify(this.data) } }
  const make = () => createVibe({
    url: 'https://page.test/api/push', token: 'bot-secret', store, now: () => clock.time, current: () => version, later: (act, ms) => { waiting.push({ act, ms }) },
    say: async (chat, text) => { said.push([chat, text]) }, update: async () => { installs.push(1); const result = results.length > 1 ? results.shift() : results[0]; return { result, why: 'why' } },
    post: async (url, token, body) => { assert.equal(url, 'https://page.test/api/vibe'); const { code, body: json } = await call(token, body); if (code !== 200) throw new Error(`The page said ${code}`); return json }
  })
  const tellBot = (id, kind, text, sha) => call('mac-secret', { id, kind, text, sha })
  return { vibe: make(), make, call, store, hooked, said, waiting, clock, installs, tellBot, setVersion: value => { version = value } }
}

test('a request goes out signed, the estimate comes back, and the finished version installs itself', async t => {
  const { vibe, make, store, hooked, said, tellBot, installs } = setup(t)
  assert.equal(await vibe.send('g', 'add a coin flip'), LINES.vibeSent)
  const { body, headers } = hooked[0], { id, prompt } = JSON.parse(body)
  assert.equal(prompt, 'add a coin flip')
  // Nothing about the chat goes out.
  assert.deepEqual(Object.keys(JSON.parse(body)), ['id', 'prompt'])
  assert.equal(headers['x-vibe-signature'], `sha256=${createHmac('sha256', 'signing').update(body).digest('hex')}`)
  await tellBot(id, 'eta', 'about 5 minutes')
  await tellBot('someone-elses-job-1', 'say', 'not for anyone here')
  await vibe.tick()
  assert.deepEqual(said, [['g', '⏱️ about 5 minutes']])
  await tellBot(id, 'done', 'try /flip', SHA)
  await vibe.tick()
  assert.deepEqual([said.at(-1), installs.length], [['g', LINES.vibeDone('try /flip')], 1])
  // After the restart it's a new bot with the same file.
  assert.equal(JSON.parse(store.saved).jobs.length, 1)
  assert.deepEqual(make().landed({ worked: true, title: 'x' }), ['g'])
  assert.deepEqual([said.at(-1), store.data.jobs.length], [['g', LINES.vibeLive], 0])
})

test('a push GitHub does not show yet is tried again, and one that is already in is not', async t => {
  const { vibe, hooked, said, waiting, tellBot, installs, setVersion } = setup(t, { results: ['none', 'installed'] })
  await vibe.send('g', 'x')
  await tellBot(JSON.parse(hooked[0].body).id, 'done', 'ok', SHA)
  await vibe.tick()
  await waiting.find(({ ms }) => ms === 60_000).act()
  assert.equal(installs.length, 2)
  await vibe.send('g', 'y')
  setVersion(SHA)
  await tellBot(JSON.parse(hooked[1].body).id, 'done', 'ok', SHA)
  await vibe.tick()
  assert.deepEqual([installs.length, said.at(-1)[1]], [2, LINES.vibeLive])
})

test('a question, a failure, a closed computer and too many at once', async t => {
  const { vibe, hooked, said, clock, store, tellBot } = setup(t)
  const last = () => JSON.parse(hooked.at(-1).body).id
  for (const [kind, line] of [['ask', LINES.vibeAsk('hm')], ['fail', LINES.vibeFail('hm')], ['done', LINES.vibeOver('hm')]]) {
    await vibe.send('g', 'x')
    await tellBot(last(), kind, 'hm')
    await vibe.tick()
    assert.deepEqual([said.at(-1)[1], store.data.jobs.length], [line, 0])
  }
  for (let count = 0; count < MOST_OPEN; count++) await vibe.send('g', 'x')
  assert.equal(await vibe.send('g', 'x'), LINES.vibeFull(MOST_OPEN))
  said.length = 0
  clock.time += QUIET_MS + 1
  await vibe.tick(); await vibe.tick()
  assert.deepEqual(said.map(([, text]) => text), Array(MOST_OPEN).fill(LINES.vibeQuiet))
  clock.time += KEEP_MS
  await vibe.tick()
  assert.equal(store.data.jobs.length, 0)
})

test('the site only listens to the two secrets, and each may do only its part', async t => {
  const { vibe, call, store, hooked } = setup(t, { hookStatus: 401 })
  const id = 'b'.repeat(24)
  assert.equal((await call('wrong', { do: 'send', id, prompt: 'x' })).code, 401)
  // The computer's secret can't start anything: it's read as news, and that isn't any.
  assert.equal((await call('mac-secret', { do: 'send', id, prompt: 'x' })).code, 400)
  assert.equal((await call('bot-secret', { do: 'send', id: 'short', prompt: 'x' })).code, 400)
  assert.equal(hooked.length, 0)
  assert.equal(await vibe.send('g', 'x'), LINES.vibeUnsent)
  assert.equal(store.data.jobs.length, 0)
})

test('/vibecode is for the owner alone', async () => {
  const sent = [], prompts = []
  const ask = async (prompt, about = {}) => {
    sent.length = 0
    await createBot({ gemini: {}, state: { isOpen: () => true } })({ chatId: 'g', send: async content => { sent.push(content.text) }, chat: { isGroup: true, vibecode: async text => { prompts.push(text); return LINES.vibeSent }, ...about }, request: { prompt, command: readCommand(prompt), sender: ['a@lid'], isOwner: true, quotedText: '', attachments: [] } })
    return sent[0]
  }
  // Also not for what the bot's own number says, which counts as the owner elsewhere.
  assert.equal(await ask('/vibecode add x'), LINES.ownerOnly)
  assert.equal(await ask('/vibecode', { isBoss: true }), LINES.vibeHow)
  assert.equal(await ask('/vibe add x', { isBoss: true }), LINES.vibeSent)
  assert.deepEqual(prompts, ['add x'])
})
