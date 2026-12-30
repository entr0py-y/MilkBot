import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { readCommand, runCommand } from '../src/commands.js'
import { createReminders, MOST_REMINDERS, readReminder, whenOf } from '../src/remind.js'
import { openStore } from '../src/store.js'
import { LINES } from '../src/voice.js'

// A Wednesday, 11:30.
const NOW = new Date(2026, 11, 30, 11, 30).getTime(), on = (...when) => new Date(...when).getTime()
const read = text => readReminder(text, NOW)

test('/remind reads the time in front of the text', () => {
  for (const [text, at, what] of [
    ['8pm book tickets', on(2026, 11, 30, 20), 'book tickets'], ['at 8:30 pm to call mom', on(2026, 11, 30, 20, 30), 'call mom'], ['2h', NOW + 2 * 3_600_000, ''],
    ['1h30m tea', NOW + 90 * 60_000, 'tea'], ['me in 20 min maggi', NOW + 20 * 60_000, 'maggi'], ['half an hour tea', NOW + 30 * 60_000, 'tea'],
    // Already over today, so it's tomorrow's.
    ['9am standup', on(2026, 11, 31, 9), 'standup'], ['12am cake', on(2026, 11, 31), 'cake'], ['18:30 train', on(2026, 11, 30, 18, 30), 'train'],
    ['tomorrow 9am exam', on(2026, 11, 31, 9), 'exam'], ['tomorrow exam', on(2026, 11, 31, 9), 'exam'], ['friday 6pm movie', on(2027, 0, 1, 18), 'movie'],
    ['wednesday 10am x', on(2027, 0, 6, 10), 'x'], ['wednesday 5pm x', on(2026, 11, 30, 17), 'x'], ['3 jan 10am trip', on(2027, 0, 3, 10), 'trip'], ['3/1 5pm trip', on(2027, 0, 3, 17), 'trip'],
    ['in 2 days at 9am fees', on(2027, 0, 1, 9), 'fees'], ['tonight call', on(2026, 11, 30, 21), 'call'], ['tonight 12:30 stream', on(2026, 11, 31, 0, 30), 'stream'],
    ['kal subah 8 baje gym', on(2026, 11, 31, 8), 'gym'], ['aaj raat 9 baje call', on(2026, 11, 30, 21), 'call'], ['kal shaam ko milna', on(2026, 11, 31, 18), 'milna']
  ]) assert.deepEqual(read(text), { at, what }, text)
})

test('/remind also takes the time at the end, and leaves other numbers alone', () => {
  assert.deepEqual(read('book tickets at 8pm'), { at: on(2026, 11, 30, 20), what: 'book tickets' })
  assert.deepEqual(read('Meeting with Sam on friday at 5pm'), { at: on(2027, 0, 1, 17), what: 'Meeting with Sam' })
  assert.deepEqual(read('book 8pm show at 5pm'), { at: on(2026, 11, 30, 17), what: 'book 8pm show' })
  assert.deepEqual(read('sun cream 5pm'), { at: on(2026, 11, 30, 17), what: 'sun cream' })
  for (const text of ['', 'hello there', '1/2 cup sugar', '5 movies', '2027', '25:00 x', '13pm x', '31 feb x', 'today x', '0m x']) assert.equal(read(text), null, text)
  for (const text of ['today 9am x', '30 dec 9am gift']) assert.deepEqual(read(text), { error: 'past' }, text)
  assert.deepEqual(read('400 days x'), { error: 'far' })
})

test('a time is said the way people say it', () => {
  assert.equal(whenOf(on(2026, 11, 30, 20), NOW), 'today 8:00 pm')
  assert.equal(whenOf(on(2026, 11, 31), NOW), 'tomorrow 12:00 am')
  assert.equal(whenOf(on(2027, 0, 1, 9, 5), NOW), 'fri 1 jan 9:05 am')
})

const setUp = () => {
  const file = path.join(mkdtempSync(path.join(os.tmpdir(), 'remind-')), 'reminders.json'), world = { time: NOW }
  return { world, file, reminders: createReminders({ store: openStore(file), now: () => world.time }) }
}

test('/remind sets, lists and drops reminders, each person their own', async () => {
  const { reminders } = setUp(), sent = []
  const run = async (text, more = {}) => {
    sent.length = 0
    await runCommand({ command: readCommand(text), request: { sender: ['1@lid', '1@s.whatsapp.net'], quotedText: '', attachments: [], ...more }, chatId: 'g@g.us', chat: { isGroup: true }, send: async ({ text: said }) => { sent.push(said) }, reminders })
    return sent.join('\n')
  }
  assert.equal(await run('/remind'), LINES.remindHow)
  assert.equal(await run('/reminders'), LINES.remindNone)
  assert.equal(await run('/remind whatever'), LINES.remindHow)
  assert.match(await run('/remind 3h @77 call me', { targets: ['77@lid'] }), /^⏰ ok, \*/)
  // A reply without a tag is about the message, and only its id is kept.
  assert.match(await run('/remind 2h', { targets: ['5@lid'], quotedText: 'a secret', quotedKey: { id: 'Q', fromMe: false, participant: '5@lid' } }), /^⏰ ok/)
  const [first, second] = reminders.of('g@g.us', ['1@lid'])
  assert.deepEqual([first.quoted, first.what, first.about], [{ id: 'Q', fromMe: false, participant: '5@lid' }, '', []])
  assert.deepEqual([second.what, second.about], ['@77 call me', ['77@lid']])
  assert.doesNotMatch(JSON.stringify([first, second]), /secret/)
  assert.match(await run('/reminders'), /1\. \*.*\* the message you replied to\n2\. \*.*\* @77 call me/)
  assert.equal(await run('/reminders', { sender: ['2@lid'] }), LINES.remindNone)
  assert.equal(await run('/remind cancel 1', { sender: ['2@lid'] }), LINES.remindNone)
  assert.equal(await run('/remind cancel'), LINES.remindWhich)
  assert.equal(await run('/remind cancel 3'), LINES.remindWhich)
  assert.match(await run('/remind cancel 1'), /^ok, dropped/)
  assert.deepEqual(reminders.of('g@g.us', ['1@lid']), [second])
  for (let i = 1; i < MOST_REMINDERS; i++) await run('/remind 5h x')
  assert.equal(await run('/remind 5h x'), LINES.remindFull(MOST_REMINDERS))
  assert.equal(await run('/remind cancel all'), LINES.remindGoneAll(MOST_REMINDERS))
})

test('reminders survive a restart, come out on time, and say when they are late', () => {
  const { reminders, world, file } = setUp()
  reminders.add({ chat: 'g@g.us', ids: ['1@lid'], at: NOW + 60_000, what: 'tea @77', about: ['77@lid'] })
  reminders.add({ chat: '1@lid', ids: ['1@lid'], at: NOW + 60_000, what: '' })
  const again = createReminders({ store: openStore(file), now: () => world.time })
  assert.equal(again.due().length, 0)
  world.time += 60_000
  const [group, direct] = again.due()
  assert.deepEqual(again.message(group), { text: '⏰ @1 tea @77', mentions: ['1@lid', '77@lid'] })
  assert.deepEqual(again.message(direct), { text: "⏰ time's up", mentions: [] })
  world.time += 3_600_000
  assert.match(again.message(group).text, /\n\(this was for today 11:31 am\. i'm late, sorry\)$/)
  // One that can't be sent is tried a few more times, a minute apart.
  again.failed(group)
  assert.deepEqual(again.due(), [direct])
  world.time += 60_000
  assert.equal(again.due().length, 2)
  for (let i = 0; i < 4; i++) again.failed(group)
  again.drop('1@lid')
  assert.deepEqual(openStore(file).data.list, [])
})
