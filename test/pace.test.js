import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createPace, isTooMuch } from '../src/pace.js'

/** A clock that only moves when it's told to, and does what's due on the way. */
function clock() {
  let at = 1_000_000_000, timers = []
  const settle = () => new Promise(resolve => setImmediate(resolve))
  return {
    now: () => at,
    later(act, ms) { timers.push({ act, at: at + ms }) },
    async pass(ms) {
      const end = at + ms
      await settle()
      for (;;) {
        const next = timers.filter(timer => timer.at <= end).sort((a, b) => a.at - b.at)[0]
        if (!next) break
        timers = timers.filter(timer => timer !== next)
        at = Math.max(at, next.at)
        next.act()
        await settle()
      }
      at = end
      await settle()
    }
  }
}
const setup = options => {
  const time = clock(), pace = createPace({ now: time.now, later: time.later, ...options }), sent = [], start = time.now()
  /** Sends some messages to a chat, one after the other like the bot does. */
  const send = async (chat, count, turn) => { for (let i = 0; i < count; i++) { await pace.turn(chat, turn); sent.push({ chat, at: time.now() - start }) } }
  return { time, pace, sent, send, of: chat => sent.filter(each => each.chat === chat).map(({ at }) => at) }
}

test('a few quick messages go out at once, and a flood is spread out', async () => {
  const { time, sent, send } = setup()
  send('a', 40)
  await time.pass(0)
  assert.equal(sent.length, 10)
  await time.pass(1500)
  assert.equal(sent.length, 11)
  await time.pass(60_000)
  assert.equal(sent.length, 40)
  // Never more than the first ten and 40 a minute.
  for (const { at } of sent) assert.ok(sent.filter(other => other.at >= at && other.at < at + 60_000).length <= 50)
})

test('several chats share one limit, and a flood in one leaves room for the others', async () => {
  const { time, pace, send, of } = setup()
  send('a', 60)
  await time.pass(20_000)
  const before = of('a').length
  send('b', 3)
  await time.pass(0)
  // Chat a is at its own limit, so there's still something left for b.
  assert.ok(of('b').length >= 1, `b got ${of('b').length} right away`)
  await time.pass(5000)
  assert.equal(of('b').length, 3)
  assert.ok(of('a').length > before)
  // Ten chats at once are too much, even though each of them is quiet.
  const many = setup()
  for (let i = 0; i < 10; i++) many.send(`c${i}`, 5)
  await many.time.pass(0)
  assert.equal(many.sent.length, 15)
  assert.ok(many.pace.breakFor('c1') > 0)
  await many.time.pass(60_000)
  assert.equal(many.sent.length, 50)
  assert.equal(many.pace.breakFor('c1'), 0)
  assert.equal(pace.isWornOut(), false)
})

test('one chat with too many people waiting gets a break, and only that one', () => {
  const { pace } = setup(), done = Array.from({ length: 10 }, () => pace.enter('a'))
  assert.ok(pace.breakFor('a') >= 5000)
  assert.equal(pace.breakFor('b'), 0)
  // It lasts until only a few are left, and not just until one has gone.
  for (const leave of done.slice(0, 6)) leave()
  assert.ok(pace.breakFor('a') > 0)
  done[6]()
  assert.equal(pace.breakFor('a'), 0)
  for (const leave of done.slice(7)) leave()
  assert.equal(pace.breakFor('a'), 0)
})

test('talking all evening ends in a longer break, not in a ban', async () => {
  const { time, pace, sent, send } = setup()
  send('a', 5000)
  await time.pass(60 * 60_000)
  // 500 in stock and 720 more in an hour.
  assert.ok(sent.length <= 1230 && sent.length > 1000, `${sent.length} in an hour`)
  assert.ok(pace.isWornOut())
  assert.ok(pace.breakFor('b') > 60_000)
  assert.equal(pace.sentIn(24 * 60), sent.length)
  assert.ok(pace.sentIn(1) <= 13)
})

test('nothing goes out while WhatsApp wants silence, not even something urgent', async () => {
  const { time, pace, sent, send } = setup()
  pace.pause(60_000)
  assert.ok(pace.isPaused())
  assert.ok(pace.breakFor('a') >= 60_000)
  send('a', 2)
  send('b', 1, { isUrgent: true })
  await time.pass(59_000)
  // Told again while everyone was waiting.
  pace.pause(30_000)
  await time.pass(29_000)
  assert.equal(sent.length, 0)
  // And then one after the other, not everything that waited in the same second.
  await time.pass(2000)
  assert.equal(sent.length, 1)
  await time.pass(3000)
  assert.equal(sent.length, 3)
  assert.equal(pace.breakFor('a'), 0)
})

test('a break from long ago says nothing about now', async () => {
  const { time, pace, send } = setup(), leave = Array.from({ length: 12 }, () => pace.enter('a'))
  assert.ok(pace.breakFor('a') > 10_000)
  for (const each of leave) each()
  await time.pass(3_600_000)
  for (const chat of ['b', 'c']) send(chat, 7)
  await time.pass(0)
  assert.equal(pace.breakFor('a'), 0)
})

test('a phone that corrects its clock does not silence the bot', async () => {
  const real = Date.now, pace = createPace()
  try {
    Date.now = () => real() + 3_600_000
    for (let i = 0; i < 20; i++) await pace.turn('a', { isUrgent: true })
    Date.now = real
    assert.ok(pace.breakFor('a') < 60_000)
  } finally { Date.now = real }
})

test('something urgent does not wait, but counts', async () => {
  const { time, pace, sent, send } = setup()
  send('a', 30)
  await time.pass(0)
  assert.equal(sent.length, 10)
  send('a', 1, { isUrgent: true })
  await time.pass(0)
  assert.equal(sent.length, 11)
  assert.equal(pace.sentIn(1), 11)
  // The next normal one now waits for both.
  await time.pass(1500)
  assert.equal(sent.length, 12)
  await time.pass(1500)
  assert.equal(sent.length, 12)
})

test('it knows when WhatsApp says that something was too much', () => {
  assert.ok(isTooMuch(Object.assign(new Error('rate-overlimit'), { data: 429 })))
  assert.ok(isTooMuch({ output: { statusCode: 429 } }))
  assert.equal(isTooMuch(new Error('not-authorized')), false)
  assert.equal(isTooMuch(undefined), false)
})
