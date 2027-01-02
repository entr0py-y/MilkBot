import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { createCoins } from '../src/coins.js'
import { TABOOS } from '../src/content.js'
import { chanceOf, createCrash, STEPS } from '../src/crash.js'
import { createLottery } from '../src/lottery.js'
import { playCommands } from '../src/play.js'
import { openStore } from '../src/store.js'
import { createTaboo, says, TABOO_MS } from '../src/taboo.js'
import { LINES } from '../src/voice.js'

const dir = mkdtempSync(path.join(tmpdir(), 'crash-test-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const A = ['a@lid', '1@s.whatsapp.net'], B = ['b@lid'], C = ['c@lid'], D = ['d@lid']
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }

/** `steps` is how many steps each flight makes before it crashes. */
function setup({ steps = [] } = {}) {
  const file = name => path.join(dir, `${Math.random()}-${name}.json`), held = file('held'), secret = file('secret'), world = { time: 1e12 }
  const coins = createCoins(file('coins')), lottery = createLottery({ store: openStore(file('lottery')), coins }), sent = [], edits = [], marks = [], timers = []
  const make = () => createCrash({
    store: openStore(held), coins, lottery, mark: (_, ids, name, what) => marks.push(`${name} ${what}`), later: (act, ms) => { timers.push({ act, ms }); return {} },
    say: async (_, content) => { (content.edit ? edits : sent).push(content); return { key: { id: `m${sent.length}` } } },
    random: () => steps[0]-- > 0 ? 0 : (steps.shift(), 999_999)
  })
  const makeTaboo = () => createTaboo({ store: openStore(secret), coins, lottery, random: () => 0, now: () => world.time })
  const crash = make(), taboo = makeTaboo()
  const run = async (command, args, sender = A, { isAdmin = false, isOwner = false } = {}) => {
    await playCommands({
      request: { sender, name: { a: 'Asha', b: 'Bo', c: 'Cy', d: 'Dev' }[sender[0][0]], targets: [], isOwner }, args, chatId: 'g', say: async text => { sent.push({ text }) }, send: async content => { sent.push(content) },
      chat: { isGroup: true, group: async () => ({ people: [A, B, C, D], isAdmin: () => isAdmin }) }, activity: {}, coins, crash, taboo
    })[command]()
    await settle()
    return sent.at(-1)?.text
  }
  return {
    coins, crash, taboo, world, sent, edits, marks, timers, make, makeTaboo, run, has: ids => coins.balance('g', ids), last: () => sent.at(-1).text, pot: () => lottery.status('g').pot,
    react: async (ids, name, emoji = '🔥') => { crash.reacted('g', ids, name, 'm1', emoji); await settle() }, tick: async () => { timers.at(-1).act(); await settle() }
  }
}

test('/crash: everyone bets what they like, and gets out before it crashes or not at all', async () => {
  const { run, react, tick, crash, has, last, pot, sent, edits, marks, timers, coins } = setup({ steps: [3] })
  assert.equal(await run('crash', ''), LINES.crashHow)
  assert.equal(await run('crash', '50'), LINES.crashRange(100, 5000))
  assert.equal(await run('crash', '1010'), LINES.betTooMuch(1000))
  sent.length = 0
  coins.add('g', D, -700)
  await run('crash', '600')
  assert.match(last(), /\*in:\* Asha 600$/)
  assert.equal(timers.at(-1).ms, 30_000)
  await react(B, '*Bo*')
  await run('crash', '250', C)
  await react(D, 'Dev'); await react(D, 'Dev')
  assert.deepEqual(sent.slice(1).map(({ text }) => text), [LINES.crashPoor('@d', 300, 100)])
  assert.match(edits.at(-1).text, /\*in:\* Asha 600, Bo 600, Cy 250$/)
  assert.deepEqual([has(A), has(B), has(C)], [400, 400, 750])
  await react(B, 'Bo', ''); assert.equal(has(B), 1000)
  await react(B, 'Bo')
  assert.equal(await run('crash', '100', C), LINES.crashIn)
  assert.equal(await run('crash', 'go', C), LINES.crashNotYours)
  await run('crash', 'go')
  assert.match(edits.at(-1).text, /3 on board, no more joining$/)
  assert.equal(await run('crash', '100', D), LINES.crashOn)
  for (const more of [{}, { isAdmin: true }]) assert.equal(await run('cancel', '', A, more), LINES.crashNoStop)

  // Not before it's off the ground, and only people who are on it.
  assert.equal(crash.move('g', A, 'out'), '❌')
  assert.deepEqual([[A, 'Out!'], [A, 'cash out'], [A, 'get out'], [D, 'out']].map(([ids, text]) => crash.isMove('g', ids, text)), [true, true, false, false])
  await tick()
  assert.match(edits.at(-1).text, /\*1\.2x\*\n\n🪑 Asha 600 is now 720/)
  await tick()
  assert.equal(crash.move('g', C, 'out'), '✅')
  assert.deepEqual([has(C), crash.isMove('g', C, 'out')], [750 + 375, false])
  await tick()
  assert.match(edits.at(-1).text, /\*2x\*\n\n🪑 Asha 600 is now 1200\n✅ Cy out at 1\.5x\n🪑 Bo 600 is now 1200/)
  assert.equal(crash.move('g', A, 'out'), '✅')
  await tick()
  assert.equal(last(), '💥 *CRASHED* right after 2x\n\n✅ @a out at 2x, +600 🪙\n✅ @c out at 1.5x, +125 🪙\n❌ @b -600 🪙\n> 150 🪙 of it went into the lottery pot')
  assert.deepEqual([has(A), has(B), has(C), pot(), crash.isOn('g')], [1600, 400, 1125, 150, false])
  assert.deepEqual(marks.sort(), ['Asha crashWins', 'Asha played:crash', 'Asha won:crash', 'Bo lostCoins', 'Bo played:crash', 'Cy played:crash'])
})

test('/crash: when everyone is out it says how far it would have gone, and the top pays everyone', async () => {
  const alone = setup({ steps: [4, 0, 990] })
  await alone.run('crash', 'all')
  await alone.tick(); await alone.tick()
  assert.equal(alone.crash.move('g', A, 'out'), '✅')
  await settle()
  assert.match(alone.last(), /would've made it to \*3x\*[\s\S]*out at 1\.2x, \+200/)
  assert.deepEqual([alone.has(A), alone.marks], [1200, []])
  await alone.run('crash', '200')
  await alone.tick(); await alone.tick()
  assert.match(alone.last(), /on takeoff\. rip\n\n❌ @a -200/)
  await alone.run('crash', '100')
  for (let step = 0; step <= STEPS.length; step++) await alone.tick()
  assert.match(alone.last(), /\*24x\.\*[\s\S]*\+2300/)
  assert.equal(alone.has(A), 1000 + 2300)
})

test('/crash: a restart or a call-off gives back what is still in, and no more', async () => {
  const { run, has } = setup({ steps: [5] })
  await run('crash', '500')
  assert.equal(await run('cancel', ''), LINES.cancelled('crash'))
  assert.equal(has(A), 1000)
  const other = setup({ steps: [5] })
  await other.run('crash', '500')
  await other.react(B, 'Bo')
  await other.run('crash', 'go')
  await other.tick()
  other.crash.move('g', A, 'out')
  other.make(); other.make()
  assert.deepEqual([other.has(A), other.has(B)], [1100, 1000])
})

test('/crash: wherever someone gets out, 96% comes back in the long run', () => {
  let reach = 1
  for (const [step, mult] of STEPS.entries()) {
    assert.ok(chanceOf(step) >= 0.5 - 1e-9 && chanceOf(step) < 0.9)
    reach *= chanceOf(step)
    assert.ok(Math.abs(reach * mult - 0.96) < 1e-9)
  }
})

test('/taboo: the first to say the word pays, into the lottery', async () => {
  const { run, taboo, has, pot, last, coins } = setup()
  assert.equal(await run('taboo', 'stop'), LINES.tabooNone)
  assert.equal(await run('taboo', '5000'), LINES.tabooHow(100, 1000))
  assert.equal(await run('taboo', 'pizza'), LINES.tabooHow(100, 1000))
  assert.match(await run('taboo', ''), /pays \*250\* 🪙\n\nhint: 4 letters/)
  assert.ok(!last().includes('food'))
  assert.equal(await run('taboo', '500'), LINES.tabooOn({ letters: 4, fine: 250, minutes: 60 }))
  assert.equal(taboo.hear('other', B, 'food'), null)
  assert.equal(taboo.hear('g', B, 'seafood is nice'), null)
  assert.deepEqual(taboo.hear('g', B, 'where is my FOOD?'), { word: 'food', paid: 250 })
  assert.equal(taboo.hear('g', C, 'food'), null)
  assert.deepEqual([has(B), has(C), pot()], [750, 1000, 250])
  // The next one is another word, and nobody pays what they don't have.
  await run('taboo', '1000')
  coins.add('g', C, -900)
  assert.deepEqual(taboo.hear('g', C, 'i slept'), { word: 'sleep', paid: 100 })
  assert.match(LINES.tabooCaught('@c', 'sleep', 0), /0 🪙/)
  // Only whoever started it or an admin ends it early.
  await run('taboo', '')
  assert.equal(await run('taboo', 'stop', B), LINES.hangNotYours)
  assert.equal(await run('taboo', 'stop', B, { isAdmin: true }), LINES.tabooStopped('tomorrow'))
})

test('/taboo: it lasts an hour, also over a restart, and ends once', async () => {
  const { run, taboo, world, makeTaboo } = setup()
  await run('taboo', '')
  assert.deepEqual(taboo.over(), [])
  const next = makeTaboo()
  assert.equal(next.status('g').letters, 4)
  world.time += TABOO_MS
  assert.equal(next.hear('g', B, 'food'), null)
  assert.deepEqual([next.over(), next.over()], [[{ chat: 'g', word: 'food' }], []])
})

test('/taboo knows a word when it sees one', () => {
  const good = ['good'], sleep = ['sleep', 'slept'], bro = ['yaar', 'yar']
  assert.deepEqual(['goooood', 'GOOD!', 'god', 'goodbye', 'https://good.com/good', 'so good.'].map(text => says(text, good)), [true, true, false, false, false, true])
  assert.deepEqual([says('i slept', sleep), says('sleepy', sleep), says('yaaaaar', bro), says('yarr', bro)], [true, false, true, false])
  const forms = TABOOS.flatMap(line => line.split(' '))
  assert.equal(new Set(forms).size, forms.length)
  for (const form of forms) assert.match(form, /^[a-z]+$/)
})
