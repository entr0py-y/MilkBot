import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DISASTERS } from '../src/content.js'
import { createGemini } from '../src/gemini.js'
import { playCommands } from '../src/play.js'
import { ALIVE_PRIZE, BEST_PRIZE, createSurvive, GAP_MS, NUDGE_MS, PLAN_MS, readVerdicts } from '../src/survive.js'
import { LINES } from '../src/voice.js'

const A = ['a@lid', '1@s.whatsapp.net'], B = ['b@lid'], C = ['c@lid'], D = ['d@lid'], NAMES = { a: 'Asha', b: 'Bo', c: 'Cy', d: 'Dev' }
const settle = async () => { for (let i = 0; i < 60; i++) await Promise.resolve() }
const lives = (who, score = 7) => ({ who, flag: 'fine', survives: true, score, story: `you made it ${who}` }), dies = who => ({ who, flag: 'fine', survives: false, score: 2, story: `you got eaten ${who}` })

/** `verdicts` is what the AI says, or a list of things it does one after the other. */
function setup({ verdicts = [] } = {}) {
  const world = { time: 0, asked: [], beats: [], verdicts }, sent = [], edits = [], marks = [], timers = [], paid = [], dms = []
  const survive = createSurvive({
    say: async (_, content) => { (content.edit ? edits : sent).push(content); return { key: { id: `m${sent.length}` } } }, dm: async (ids, text) => { dms.push([ids[0], text]) },
    judge: async about => { world.asked.push(about); const answer = typeof world.verdicts === 'function' ? await world.verdicts(world.asked.length) : world.verdicts; if (answer instanceof Error) throw answer; return answer },
    link: () => 'wa.me/bot', random: () => 0, pay: (_, ids, coins) => { paid.push([ids[0][0], coins]); return coins }, mark: (_, ids, name, what) => marks.push(`${name} ${what}`),
    beat: (_, game, winners, losers) => world.beats.push([game, winners.map(({ name }) => name), losers.map(({ name }) => name)]), later: (act, ms) => { timers.push({ act, at: world.time + ms }); return {} }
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
  const run = async (args, sender = A, chatId = 'g') => {
    await playCommands({ request: { sender, name: NAMES[sender[0][0]], targets: [] }, args, chatId, send: async content => { sent.push(content) }, say: async text => { sent.push({ text }) }, chat: { isGroup: true, group: async () => ({ people: [A, B, C, D], isAdmin: () => false }) }, activity: {}, coins: {}, survive }).survive()
    await settle()
    return sent.at(-1)?.text
  }
  const react = async (ids, emoji = '🧟') => { survive.reacted('g', ids, NAMES[ids[0][0]], 'm1', emoji); await settle() }
  const plan = async (ids, text) => { const answer = survive.heard(ids, text); await settle(); return answer }
  return { world, survive, sent, edits, marks, paid, dms, pass, run, react, plan, last: () => sent.at(-1).text }
}

test('/survive: everyone sends a plan in private, and hears one by one how it went', async () => {
  const { world, survive, sent, edits, marks, paid, dms, pass, run, react, plan, last } = setup({ verdicts: [dies(1), lives(2, 6), lives(3, 9)] })
  await run('')
  assert.match(sent[0].text, /\*in:\* Asha$/)
  assert.equal(await run('go'), LINES.surviveFew(2))
  await react(B); await react(C); await react(D); await react(D, ''); await react(D)
  assert.equal(await run('go', B), LINES.surviveJoin)
  assert.equal(survive.heard(A, 'run away fast'), null)
  await run('go')
  assert.ok(DISASTERS.some(each => last().includes(each)))
  assert.match(last(), /wa\.me\/bot\n\nplans: 0 of 4$/)
  assert.equal(await run('', D), LINES.surviveOn)

  assert.equal(await plan(['z@lid'], 'run away fast'), null)
  assert.equal(await plan(A, '/coins'), null)
  assert.equal(await plan(A, 'my plan: '), LINES.surviveShort)
  assert.equal(await plan(A, 'hi'), LINES.surviveShort)
  assert.equal(await plan(A, 'My plan: i *run*\n away'), LINES.surviveGot)
  assert.match(edits.at(-1).text, /plans: 1 of 4 \(Asha\)$/)
  // Nobody sees the plans before it's over.
  assert.ok(![...sent, ...edits].some(({ text }) => text.includes('i run away')))
  assert.equal(await plan(A, 'i run away with a goat'), LINES.surviveChanged)
  await plan(B, 'i climb a tree'); await plan(C, `i dig ${'x'.repeat(400)}`)
  await pass(NUDGE_MS)
  assert.equal(last(), LINES.surviveNudge(['@d'], 30))
  assert.deepEqual(sent.at(-1).mentions, ['d@lid'])
  assert.equal(world.asked.length, 0)
  const before = sent.length
  await pass(PLAN_MS - NUDGE_MS)
  assert.deepEqual([world.asked[0].chat, world.asked[0].plans.slice(0, 2)], ['g', ['i run away with a goat', 'i climb a tree']])
  assert.equal(world.asked[0].plans[2].length, 303)
  assert.ok(!JSON.stringify(world.asked).includes('Asha'))
  assert.ok(!edits.at(-1).text.includes('wa.me'))
  assert.deepEqual(sent.slice(before, before + 2).map(({ text }) => text), [LINES.surviveJudging, LINES.surviveIdle(['Dev'])])
  // The best plan comes last.
  await pass(GAP_MS * 2)
  const told = sent.slice(before + 2).map(({ text }) => text)
  assert.equal(told.length, 3)
  assert.ok(told.some(text => text === LINES.surviveTold({ name: 'Asha', plan: 'i run away with a goat', lives: false, story: 'you got eaten 1' })))
  assert.match(told[2], /^✅ \*Cy\*/)
  assert.equal(survive.isOn('g'), true)
  await pass(GAP_MS)
  assert.equal(survive.isOn('g'), false)
  assert.equal(last(), `*🧟 WHO MADE IT*\n🏆 Cy, best plan (+${BEST_PRIZE} 🪙)\n✅ Bo (+${ALIVE_PRIZE} 🪙)\n💀 Asha\n💀 Dev`)
  assert.deepEqual(paid, [['c', BEST_PRIZE], ['b', ALIVE_PRIZE]])
  assert.deepEqual(world.beats, [['survive', ['Cy'], ['Asha', 'Bo', 'Dev']]])
  assert.equal(marks.filter(line => line.endsWith('played:survive')).length, 4)
  assert.deepEqual(marks.filter(line => /surviveWins|won:/.test(line)), ['Cy surviveWins', 'Cy won:survive'])
  assert.deepEqual(dms, [])
})

test('/survive: goes on as soon as everyone has a plan, and the first of two equal ones is the best', async () => {
  const { world, run, react, plan, pass, last } = setup({ verdicts: [lives(1, 8), lives(2, 8)] })
  await run(''); await react(B); await run('go')
  await plan(B, 'i play dead'); assert.equal(await plan(A, 'i sing loudly'), LINES.surviveLast)
  assert.equal(world.asked.length, 1)
  await pass(GAP_MS * 2)
  assert.match(last(), /🏆 Bo, best plan.*\n✅ Asha/)
})

test('/survive: a plan that is no game is left out quietly, with a kind word in private', async () => {
  const { sent, dms, run, react, plan, pass, last, paid, world } = setup({ verdicts: [{ who: 1, flag: 'worrying', survives: false, score: 0, story: '' }, { who: 2, flag: 'unfit', survives: true, score: 9, story: 'x' }] })
  await run(''); await react(B); await run('go')
  await plan(A, 'something sad'); await plan(B, 'something rude')
  await pass(GAP_MS * 2)
  assert.deepEqual(dms, [['a@lid', LINES.surviveCare]])
  assert.ok(!sent.some(({ text }) => /something (?:sad|rude)|💀|dead/.test(text)))
  assert.match(last(), /➖ Asha\n➖ Bo/)
  assert.deepEqual([paid, world.beats], [[], []])
})

test('/survive: ends well when it goes wrong', async t => {
  t.mock.method(console, 'error', () => {})
  const alone = setup()
  await alone.run(''); await alone.pass(60_000)
  assert.equal(alone.last(), LINES.surviveFew(2))
  assert.equal(await alone.run('stop'), LINES.surviveNone)

  const silent = setup()
  await silent.run(''); await silent.react(B); await silent.run('go'); await silent.pass(PLAN_MS)
  assert.equal(silent.last(), LINES.surviveNobody)
  assert.equal(silent.world.asked.length, 0)

  // It gets a second try, and then everyone lives.
  const start = async game => { await game.run(''); await game.react(B); await game.run('go'); await game.plan(A, 'i play dead'); await game.plan(B, 'i sing loudly') }
  const second = setup({ verdicts: count => count === 1 ? [lives(1)] : [lives(1), dies(2)] })
  await start(second)
  assert.equal(second.world.asked.length, 2)
  await second.pass(GAP_MS * 2)
  assert.match(second.last(), /🏆 Asha/)
  const broken = setup({ verdicts: new Error('busy') })
  await start(broken)
  assert.equal(broken.last(), LINES.surviveBroken)
  assert.equal(broken.survive.isOn('g'), false)
  assert.deepEqual(broken.paid, [])

  // Stopped while the AI still thinks.
  let answer
  const stopped = setup({ verdicts: () => new Promise(resolve => { answer = resolve }) })
  await start(stopped)
  assert.equal(await stopped.plan(A, 'one more idea'), LINES.surviveLate)
  assert.equal(await stopped.run('stop'), LINES.cancelled('survive'))
  const { length } = stopped.sent
  answer([lives(1), lives(2)]); await settle(); await stopped.pass(300_000)
  assert.equal(stopped.sent.length, length)
})

test('/survive: what the AI says is checked, and it only gets the plans', async () => {
  assert.throws(() => readVerdicts([lives(1)], 2)); assert.throws(() => readVerdicts(null, 1)); assert.throws(() => readVerdicts([{ ...lives(1), story: '' }], 1)); assert.throws(() => readVerdicts([{ ...lives(1), survives: 'yes' }], 1))
  const [{ story }] = readVerdicts([{ ...lives(1), story: `*you*\n\nwon https://x.test ${'a'.repeat(400)}` }], 1)
  assert.match(story, /^you won a+\.\.\.$/); assert.equal(story.length, 263)

  const asked = [], gemini = createGemini({ interactions: { create: async request => { asked.push(request); return { output_text: JSON.stringify({ results: [lives(1)] }) } } } })
  assert.deepEqual(await gemini.judgePlans({ disaster: 'a lion', plans: ['i run'], language: 'hinglish' }), [lives(1)])
  assert.deepEqual(JSON.parse(asked[0].input), { disaster: 'a lion', plans: [{ who: 1, plan: 'i run' }] })
  assert.match(asked[0].system_instruction, /every story in Hinglish/)
})

test('the disasters are short, different, and read the same way', () => {
  assert.equal(new Set(DISASTERS).size, DISASTERS.length)
  assert.ok(DISASTERS.length >= 70)
  for (const each of DISASTERS) assert.ok(each.length <= 130 && each === each.toLowerCase() && !/[.\s]$/.test(each), each)
})
