import assert from 'node:assert/strict'
import test from 'node:test'
import { agoOf, chatLines, missedOf, readAsked } from '../src/catchup.js'
import { createGemini } from '../src/gemini.js'
import { readCommand, runCommand } from '../src/commands.js'
import { LINES } from '../src/voice.js'

const NOW = new Date(2026, 11, 28, 20, 0).getTime()
const MIN = 60_000
/** A chat where 1 wrote 3 hours ago, then others talked. */
const chatOf = (count = 12) => [
  { ids: ['2@lid'], text: 'old stuff', at: NOW - 200 * MIN },
  { ids: ['1@lid'], text: 'gn guys', at: NOW - 180 * MIN },
  ...Array.from({ length: count }, (_, at) => ({ ids: [at % 2 ? '2@lid' : '3@lid'], text: at === 3 ? 'meet at 6 tomorrow @111 you coming?' : `message ${at}`, at: NOW - (170 - at * 10) * MIN })),
  { ids: ['3@lid'], text: '/sticker', at: NOW - MIN }
]

test('/catchup reads how far back someone asked for', () => {
  assert.deepEqual(readAsked(''), {})
  assert.deepEqual(readAsked('3h'), { ms: 3 * 60 * MIN })
  assert.deepEqual(readAsked('45 min'), { ms: 45 * MIN })
  assert.deepEqual(readAsked('2 days'), { ms: 2 * 24 * 60 * MIN })
  assert.deepEqual(readAsked('200'), { count: 200 })
  assert.deepEqual(readAsked('9000'), { count: 400 })
  assert.deepEqual(readAsked('what happened'), { bad: true })
  assert.deepEqual([agoOf(5 * MIN), agoOf(170 * MIN), agoOf(3 * 24 * 60 * MIN)], ['5m', '3h', '3d'])
})

test('/catchup picks what came after your last message, without commands or your own lines', () => {
  const { missed, since } = missedOf({ messages: chatOf(), sender: ['1@lid'], now: NOW })
  assert.equal(missed.length, 12)
  assert.equal(missed[0].text, 'message 0')
  assert.equal(since, 170 * MIN)
  assert.equal(missedOf({ messages: chatOf(), sender: ['1@lid'], asked: { ms: 100 * MIN }, now: NOW }).missed.length, 5)
  assert.equal(missedOf({ messages: chatOf(), sender: ['1@lid'], asked: { count: 5 }, now: NOW }).missed.length, 5)
  // Someone who never wrote gets everything the bot saw.
  assert.equal(missedOf({ messages: chatOf(), sender: ['9@lid'], now: NOW }).isAll, true)
})

test('/catchup turns tags into names and calls the reader "@you"', () => {
  const names = { '2@lid': 'Rahul', '3@lid': 'Priya', '22222@s.whatsapp.net': 'Aman' }
  const nameOf = ids => ids.map(id => names[id]).find(Boolean) ?? ''
  const missed = [{ ids: ['3@lid'], text: 'meet at 6 @11111 and @22222', at: NOW }, { ids: ['8@lid'], text: 'ok', at: NOW }]
  assert.equal(chatLines({ missed, nameOf, sender: ['11111@s.whatsapp.net', '1@lid'], timeOf: () => '20:00' }), '[20:00] Priya: meet at 6 @you and @Aman\n[20:00] someone: ok')
  // Too much text: the newest stay.
  const long = Array.from({ length: 200 }, (_, at) => ({ ids: ['2@lid'], text: `${at} ${'x'.repeat(390)}`, at: NOW }))
  const lines = chatLines({ missed: long, nameOf, sender: [], timeOf: () => '20:00' }).split('\n')
  assert.ok(lines.length < 200 && lines.at(-1).includes('199 '))
})

function run(text, messages, catchUp) {
  const sent = []
  return runCommand({
    command: readCommand(text), request: { sender: ['1@lid'], quotedText: '', attachments: [], targets: [], quotedAuthor: [] }, chatId: 'g',
    send: async content => { sent.push(content) }, chat: { isGroup: true, messages: () => messages, group: async () => ({ people: [], isAdmin: () => false }) },
    mode: { language: 'english' }, activity: { nameOf: (chat, ids) => ({ '2@lid': 'Rahul', '3@lid': 'Priya' })[ids[0]] ?? '' }, catchUp
  }).then(() => sent)
}

test('/catchup sends the AI the missed chat and replies with a short summary', async () => {
  const asked = []
  const catchUp = async request => { asked.push(request); return '- Priya: meet at 6 tomorrow' }
  const realNow = Date.now
  Date.now = () => NOW
  try {
    const [reply] = await run('/catchup', chatOf(), catchUp)
    assert.equal(reply.text, `${LINES.catchupTitle(12, '3h')}\n- Priya: meet at 6 tomorrow`)
    assert.equal(asked[0].language, 'english')
    assert.match(asked[0].chat, /Priya: message 0/)
    assert.doesNotMatch(asked[0].chat, /gn guys|old stuff|\/sticker/)
    assert.equal((await run('/missed', chatOf(3), catchUp))[0].text, LINES.catchupFew(3))
    assert.equal((await run('/catchup', [], catchUp))[0].text, LINES.catchupNone)
    assert.equal((await run('/catchup lol', chatOf(), catchUp))[0].text, LINES.catchupHow)
    assert.equal((await run('/catchup', chatOf(), async () => ''))[0].text, LINES.failed)
    assert.equal(asked.length, 1)
  } finally {
    Date.now = realNow
  }
})

test('/catchup keeps only the three most important lines', async () => {
  const gemini = createGemini({ interactions: { create: async () => ({ output_text: '- 👉 one\n\n- two\n- three\n- four\n- five\n' }) } })
  assert.equal(await gemini.catchUp({ chat: '[14:05] Rahul: hi' }), '- 👉 one\n- two\n- three')
})
