import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import sharp from 'sharp'
import { runCommand } from '../src/commands.js'
import { ALSO_DRAWN, DRAWINGS } from '../src/content.js'
import * as ink from '../src/ink.js'
import { playCommands } from '../src/play.js'
import { createDrawPage, createSketch, DRAW_MS, DRAWN, EARLY, GUESS_MS, HINT_MS, LATE, readStrokes, renderDrawing } from '../src/sketch.js'
import { LINES } from '../src/voice.js'

Object.assign(process.env, { LIVE_TOKEN: 'only-for-tests', KV_REST_API_URL: 'https://redis.test', KV_REST_API_TOKEN: 'x' })
const { forgetAll } = await import('../site/api/_limit.js'), { default: hand } = await import('../site/api/draw.js'), { default: collect } = await import('../site/api/drawings.js')
const A = ['a@lid', '1@s.whatsapp.net'], B = ['b@lid'], C = ['c@lid'], D = ['d@lid'], NAMES = { a: 'Asha', b: 'Bo', c: 'Cy', d: 'Dev' }
const settle = async () => { for (let i = 0; i < 60; i++) await Promise.resolve() }
const LINE = [{ c: 0, w: 1, p: [100, 100, 500, 500, 900, 100] }]

/** The page's server, with as much of Redis as it uses. */
function setupSite(t) {
  forgetAll()
  const data = new Map(), world = { down: false }
  t.mock.method(globalThis, 'fetch', async (_, { body }) => {
    if (world.down) throw new Error('down')
    const [name, ...rest] = JSON.parse(body)
    if (name === 'MGET') return Response.json({ result: rest.map(key => data.get(key) ?? null) })
    assert.deepEqual([name, ...rest.slice(2)], ['SET', 'EX', '600'])
    data.set(rest[0], rest[1])
    return Response.json({ result: 'OK' })
  })
  const call = async (handler, body, headers = {}, method = 'POST') => {
    const out = {}
    await handler({ method, headers: { 'content-type': 'application/json', 'x-real-ip': '1.1.1.1', ...headers }, body: JSON.parse(JSON.stringify(body)) }, { setHeader() {}, status(code) { out.code = code; return this }, json(json) { out.body = json; return this } })
    return out
  }
  const page = createDrawPage({ url: 'https://page.test', token: 'only-for-tests', post: async (url, token, body) => { assert.equal(url, 'https://page.test/api/drawings'); const { code, body: json } = await call(collect, body, { authorization: `Bearer ${token}` }); if (code !== 200) throw new Error(`HTTP ${code}`); return json } })
  return { data, world, call, page, put: (url, body) => call(hand, { link: new URL(url).hash.slice(1), ...body }) }
}

test('a drawing gets from the page to the bot, and only with a link from the bot', async t => {
  const { page, put, call, data, world } = setupSite(t), id = 'x'.repeat(24), url = page.link({ id, words: ['cat', 'sun', 'tv'], until: Date.now() + 60_000 })
  // Servers never see what's behind the #.
  assert.equal(new URL(url).pathname + new URL(url).search, '/draw')
  assert.equal(typeof (await put(url, {})).body.now, 'number')
  assert.deepEqual(await page.collect([id]), {})
  assert.equal((await put(url, { strokes: LINE, pick: 1 })).code, 200)
  assert.deepEqual(await page.collect([id, 'nope']), { [id]: { strokes: LINE, pick: 1, done: false } })
  assert.equal((await put(url, { strokes: LINE.map(line => ({ ...line, more: 'x' })), pick: 1, done: true })).code, 200)
  assert.deepEqual((await page.collect([id]))[id], { strokes: LINE, pick: 1, done: true })
  assert.equal(data.size, 1)

  const [text, signature] = new URL(url).hash.slice(1).split('.'), other = Buffer.from(JSON.stringify({ i: 'y'.repeat(24), w: ['cat'], u: 9e15 })).toString('base64url')
  for (const link of [`${other}.${signature}`, `${text}.${'a'.repeat(43)}`, text, '', null, 5]) assert.equal((await call(hand, { link, strokes: LINE, pick: 0 })).code, 400)
  assert.equal((await put(page.link({ id, words: ['cat'], until: Date.now() - 11_000 }), { strokes: LINE, pick: 0 })).code, 410)
  assert.equal((await put(page.link({ id, words: ['cat'], until: Date.now() - 5000 }), { strokes: LINE, pick: 0 })).code, 200)
  const bad = [[{ c: 12, w: 0, p: [1, 1] }], [{ c: 0, w: 4, p: [1, 1] }], [{ c: 0, w: 0, p: [1] }], [{ c: 0, w: 0, p: ['"/><script>', 1] }], [{ c: 0, w: 0, p: [5000, 1] }], [null], 'x', Array(2001).fill(LINE[0]), [{ c: 0, w: 0, p: Array(60_002).fill(1) }]]
  for (const strokes of bad) assert.equal((await put(url, { strokes, pick: 0 })).code, 400)
  for (const pick of [3, -1, 'length', undefined]) assert.equal((await put(url, { strokes: LINE, pick })).code, 400)
  assert.equal((await call(hand, {}, {}, 'GET')).code, 405)
  assert.equal((await call(hand, {}, { 'content-type': 'text/plain' })).code, 415)
  assert.equal((await call(collect, { ids: [id] })).code, 401)
  assert.equal((await call(collect, { ids: [id] }, { authorization: 'Bearer wrong' })).code, 401)
  world.down = true
  assert.equal((await put(url, { strokes: LINE, pick: 0 })).code, 503)
  await assert.rejects(page.collect([id]))
})

test('the page and the bot draw the same lines, and nothing odd gets into the picture', async () => {
  const [bot, site] = ['../src/ink.js', '../site/ink.js'].map(file => readFileSync(new URL(file, import.meta.url), 'utf8').split('\n').slice(1).join('\n'))
  assert.equal(bot, site)
  assert.equal(ink.pathOf([5, 5]), 'M5 5L5.1 5')
  assert.deepEqual(readStrokes([...LINE, { c: 'length', w: 0, p: ['"/>', 1] }, { c: 0, w: 0, p: [NaN, 1] }, null, { c: 99, w: 0, p: [1, 1] }]), LINE)
  assert.deepEqual(readStrokes('x'), [])
  const image = await renderDrawing([{ c: 3, w: 3, p: [500, 500] }]), { info } = await sharp(image).raw().toBuffer({ resolveWithObject: true })
  const { data } = await sharp(image).extract({ left: Math.round(info.width / 2) - 5, top: 84 + 465, width: 10, height: 10 }).raw().toBuffer({ resolveWithObject: true })
  assert.ok(data[0] > 190 && data[1] < 90 && data[2] < 90)
})

test('the words to draw are plain and different, and the other answers belong to one of them', () => {
  assert.equal(new Set(DRAWINGS).size, DRAWINGS.length)
  for (const word of DRAWINGS) assert.match(word, /^[a-z]+(?: [a-z]+)*$/)
  for (const word of Object.keys(ALSO_DRAWN)) assert.ok(DRAWINGS.includes(word), word)
})

/** A group with a game in it. `drawings` is what the page has, by person. */
function setup({ known = [A, B, C, D], unreachable = [] } = {}) {
  const world = { time: 1e12, down: false, drawings: {}, links: {}, beats: [] }, sent = [], edits = [], marks = [], timers = [], paid = []
  const page = {
    isOn: true, link: about => { world.last = about; return `link:${about.id}` },
    async collect(ids) { if (world.down) throw new Error('down'); return Object.fromEntries(ids.flatMap(id => { const who = Object.keys(world.links).find(name => world.links[name].id === id); return world.drawings[who] ? [[id, world.drawings[who]]] : [] })) }
  }
  const sketch = createSketch({
    page, say: async (_, content) => { (content.edit ? edits : sent).push(content); return { key: { id: `m${sent.length}` } } },
    dm: async (ids, text) => { if (unreachable.includes(ids)) return null; world.links[ids[0][0]] = { ...world.last, text }; return {} },
    knows: ids => known.some(each => each[0] === ids[0]), link: () => 'wa.me/bot', render: async strokes => { world.shown = strokes; return Buffer.from('picture') },
    pay: (_, ids, coins) => { paid.push([ids[0][0], coins]); return coins }, mark: (_, ids, name, what) => marks.push(`${name} ${what}`), beat: (_, game, winners, losers) => world.beats.push([game, winners.map(({ name }) => name), losers.length]),
    random: () => 0, now: () => world.time, later: (act, ms) => { timers.push({ act, at: world.time + ms }); return {} }
  })
  const pass = async ms => {
    const end = world.time + ms
    for (;;) {
      const due = timers.filter(({ at }) => at <= end).sort((a, b) => a.at - b.at)[0]
      if (!due) break
      timers.splice(timers.indexOf(due), 1)
      world.time = Math.max(world.time, due.at)
      due.act(); await settle()
    }
    world.time = end
  }
  const run = async (args, sender = A) => {
    await playCommands({ request: { sender, name: NAMES[sender[0][0]], targets: [] }, args, chatId: 'g', say: async text => { sent.push({ text }) }, send: async content => { sent.push(content) }, chat: { isGroup: true, group: async () => ({ people: [A, B, C, D], isAdmin: () => false }) }, activity: {}, coins: {}, sketch }).draw()
    await settle()
    return sent.at(-1)?.text
  }
  const react = async (ids, emoji = '🎨') => { sketch.reacted('g', ids, NAMES[ids[0][0]], 'm1', emoji); await settle() }
  const guess = async (ids, text) => { const emoji = sketch.move('g', ids, text); await settle(); return emoji }
  /** Hands in a drawing of the first of the three words. */
  const drew = (who, more = {}) => { world.drawings[who] = { strokes: LINE, pick: 0, done: true, ...more }; return world.links[who].words[0] }
  return { world, sketch, sent, edits, marks, timers, paid, pass, run, react, guess, drew, last: () => sent.at(-1).text ?? sent.at(-1).caption }
}
const wordOf = (world, caption) => { const who = Object.keys(NAMES).find(each => caption.includes(`by ${NAMES[each]}`)); return { who, word: world.links[who].words[0] } }

test('/draw: everyone draws at once, then each drawing comes once and the others guess', async () => {
  const { world, sketch, sent, edits, marks, paid, pass, run, react, guess, drew, last } = setup()
  await run('')
  assert.match(sent[0].text, /\*in:\* Asha$/)
  assert.equal(await run('go'), LINES.sketchFew(2))
  await react(B); await react(C); await react(D); await react(D, '')
  assert.match(edits.at(-1).text, /\*in:\* Asha, Bo, Cy$/)
  assert.equal(await run('go', B), LINES.sketchJoin)
  await run('go')
  assert.equal(last(), LINES.sketchDraw(DRAW_MS / 1000))
  const words = ['a', 'b', 'c'].flatMap(who => world.links[who].words)
  assert.equal(new Set(words).size, 9)
  assert.ok(!sent.some(({ text }) => words.some(word => text?.includes(`*${word}*`))))
  assert.equal(await run('', D), LINES.sketchOn)

  // Nothing comes before the last one is done, and then at the next look.
  drew('a'); drew('b')
  const before = sent.length
  await pass(20_000)
  assert.equal(sent.length, before)
  drew('c')
  await pass(5000)
  assert.equal(sent.length, before + 1)
  assert.ok(sent.at(-1).image)

  // Close, right, and anything else.
  const seen = []
  let { who, word } = wordOf(world, last())
  seen.push(who)
  const ids = { a: A, b: B, c: C }, others = () => ['a', 'b', 'c'].filter(each => each !== who)
  assert.match(last(), /^\*🎨 1\/3\*/)
  assert.ok(!last().includes(word))
  assert.equal(sketch.isMove('g', ids[others()[0]], 'what even is that'), false)
  assert.equal(sketch.isMove('g', D, word), false)
  assert.equal(sketch.asksForHelp('g', 'what is this'), true)
  const winner = others()[0]
  assert.equal(await guess(ids[winner], word.toUpperCase()), null)
  assert.equal(last(), LINES.sketchRight({ name: NAMES[winner], word, points: EARLY, artist: NAMES[who], drawn: DRAWN }))
  assert.equal(sketch.isMove('g', ids[others()[1]], word), false)
  assert.equal(sketch.asksForHelp('g', 'what is this'), false)
  const scores = { a: 0, b: 0, c: 0 }
  scores[winner] += EARLY; scores[who] += DRAWN

  await pass(3500)
  ;({ who, word } = wordOf(world, last()))
  seen.push(who)
  await pass(HINT_MS)
  assert.match(last(), /^hint: /)
  const late = others()[0]
  await guess(ids[late], word)
  assert.match(last(), new RegExp(`\\+${LATE}, and`))
  scores[late] += LATE; scores[who] += DRAWN

  // Whoever drew it says it.
  await pass(3500)
  ;({ who, word } = wordOf(world, last()))
  seen.push(who)
  assert.deepEqual(seen.sort(), ['a', 'b', 'c'])
  assert.equal(sketch.isMove('g', ids[who], 'come on'), false)
  await guess(ids[who], `its a ${word} obviously`)
  assert.equal(last(), LINES.sketchGaveAway(NAMES[who], word))
  await pass(3500)
  assert.equal(sketch.isOn('g'), false)
  assert.match(last(), /DRAW OVER/)
  assert.equal(sent.filter(({ image }) => image).length, 3)
  const best = Object.keys(scores).reduce((a, b) => scores[b] > scores[a] ? b : a)
  assert.equal(marks.filter(line => line.endsWith('played:draw')).length, 3)
  assert.equal(marks.filter(line => line.endsWith('won:draw')).length, 1)
  assert.equal(world.beats.length, 1)
  assert.deepEqual([world.beats[0][0], world.beats[0][2]], ['draw', 2])
  assert.equal(scores[world.beats[0][1][0][0].toLowerCase()], scores[best])
  assert.equal(paid.length, Object.values(scores).filter(Boolean).length)
  assert.ok(paid[0][1] > paid.at(-1)[1])
})

test('/draw: other right answers count, and one letter off gets a reaction', async () => {
  const { world, sketch, run, react, guess, pass, drew, last } = setup()
  await run(''); await react(B); await run('go')
  world.links.a.words[0] = 'television'; world.links.b.words[0] = 'spider web'
  // The game holds the same list, so what's in it can be chosen here.
  drew('a'); drew('b')
  await pass(5000)
  for (let round = 0; round < 2; round++) {
    const { who, word } = wordOf(world, last()), [artist, other] = who === 'a' ? [A, B] : [B, A]
    if (word === 'television') {
      assert.equal(sketch.isSpoiled('g', 'looks like a tv to me'), true)
      assert.equal(await guess(other, 'televsion'), '🔥')
      assert.equal(sketch.isMove('g', artist, 'my tv is better'), true)
      await guess(other, 'TV')
    } else {
      assert.equal(sketch.isSpoiled('g', 'spiderwebs'), true)
      assert.equal(sketch.isSpoiled('g', 'a website'), false)
      await guess(other, 'Spider-Web')
    }
    assert.match(last(), /^✅/)
    await pass(3500)
  }
  assert.match(last(), /DRAW OVER/)
})

test('/draw: people who never wrote to the bot text it first, and can guess without a link', async () => {
  const { world, sketch, sent, run, react, pass, drew, guess, last } = setup({ known: [A, B] })
  await run(''); await react(B); await react(C); await react(D)
  await pass(60_000)
  assert.match(last(), /@c, @d text me/)
  assert.deepEqual(sent.at(-1).mentions, ['c@lid', 'd@lid'])
  assert.equal(sketch.heard(['z@lid'], 'hi'), null)
  assert.equal(sketch.heard(C, 'hi'), LINES.sketchReady)
  assert.equal(sketch.heard(C, 'hi'), null)
  await pass(60_000)
  assert.deepEqual(Object.keys(world.links).sort(), ['a', 'b', 'c'])
  // Bo picks something and draws nothing, Cy never opens the link.
  drew('a', { done: false }); drew('b', { strokes: [] })
  await pass(DRAW_MS)
  assert.equal(sent.filter(({ image }) => image).length, 0)
  await pass(15_000)
  assert.match(last(), /1\/1\* by Asha/)
  await guess(D, world.links.a.words[0])
  assert.match(last(), /^✅ Dev/)
})

test('/draw: ends well when it goes wrong', async t => {
  t.mock.method(console, 'error', () => {})
  const alone = setup()
  await alone.run(''); await alone.pass(60_000)
  assert.equal(alone.last(), LINES.sketchFew(2))
  assert.equal(alone.sketch.isOn('g'), false)

  const nobody = setup({ unreachable: [A, B] })
  await nobody.run(''); await nobody.react(B); await nobody.run('go')
  assert.equal(nobody.last(), LINES.sketchNoDm)

  const blank = setup()
  await blank.run(''); await blank.react(B); await blank.run('go'); await blank.pass(DRAW_MS + 15_000)
  assert.equal(blank.last(), LINES.sketchBlank)

  const down = setup()
  await down.run(''); await down.react(B); await down.run('go')
  down.world.down = true
  await down.pass(DRAW_MS + 60_000)
  assert.equal(down.last(), LINES.sketchBroken)
  assert.equal(down.sketch.isOn('g'), false)

  // Back in time: a short trouble costs nothing.
  const short = setup()
  await short.run(''); await short.react(B); await short.run('go')
  short.drew('a'); short.drew('b')
  short.world.down = true; await short.pass(10_000)
  short.world.down = false; await short.pass(5000)
  assert.ok(short.sent.at(-1).image)
  // Nobody gets anything.
  await short.pass(GUESS_MS); assert.match(short.last(), /^⏰/)
  await short.pass(3500 + GUESS_MS + 3500)
  assert.match(short.last(), /DRAW OVER/)
  assert.deepEqual([short.paid, short.world.beats], [[], []])

  const stopped = setup()
  await stopped.run(''); await stopped.react(B); await stopped.run('go')
  stopped.drew('a'); stopped.drew('b')
  stopped.sketch.stop('g')
  const { length } = stopped.sent
  await stopped.pass(300_000)
  assert.equal(stopped.sent.length, length)
})

test('/ask stays away from pictures while a drawing is up', async () => {
  const said = [], ask = isUp => runCommand({
    command: { name: 'ask', args: 'what is this' }, chatId: 'g', request: { sender: A, name: 'Asha', targets: [], attachments: [{ kind: 'image' }], text: '', prompt: '', quotedText: '' }, send: async ({ text }) => { said.push(text) }, chat: { isGroup: true }, mode: {}, load: async () => { throw new Error('looked') },
    sketch: { asksForHelp: () => isUp }
  })
  await ask(true)
  assert.deepEqual(said, [LINES.raceNoHelp])
  await assert.rejects(ask(false), /looked/)
})
