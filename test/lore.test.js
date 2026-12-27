import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createLore, loreCommands } from '../src/lore.js'
import { openStore } from '../src/store.js'
import { evaluate } from '../src/trigger.js'
import { LINES } from '../src/voice.js'

const dir = mkdtempSync(path.join(tmpdir(), 'lore-'))
const NOON = new Date('2026-12-27T12:00').getTime()

function setup() {
  const file = path.join(dir, `${Math.random()}.json`), world = { time: NOON, verdict: 'ok', admin: false }, seen = new Map(), sent = [], onto = [], judged = []
  const lore = createLore({ store: openStore(file), now: () => world.time, random: () => 0 })
  const people = ['a', 'b', 'c'].map(id => [`${id}@lid`, `${id}@s.whatsapp.net`])
  /** Someone sends /lore, maybe as a reply to a message. */
  const run = async (args = '', { from = 'b', reply, text = seen.get(reply)?.text ?? '', author = 'a', own = false, tag, owner = false, isGroup = true } = {}) => {
    sent.length = onto.length = 0
    await loreCommands({
      request: { sender: [`${from}@lid`, `${from}@s.whatsapp.net`], name: from.toUpperCase(), isOwner: owner, quotedKey: reply ? { id: reply, fromMe: own } : null, quotedText: text, quotedAuthor: [`${author}@lid`], quotedName: '', targets: tag ? [`${tag}@lid`] : reply ? [`${author}@lid`] : [] },
      args, chatId: 'g', say: async line => { sent.push(line) }, lore, whoSaid: { isOn: () => world.riddle }, judgeQuote: async line => { judged.push(line); if (world.verdict === 'offline') throw new Error('offline'); return world.verdict },
      activity: { nameOf: (_, ids) => ({ a: 'Aman', b: 'Bo', c: 'Chris' })[ids[0]?.[0]] ?? '' },
      chat: { isGroup, me: ['bot@lid'], botName: 'Silk', seen: id => seen.get(id) ?? null, group: async () => ({ people, isAdmin: () => world.admin }), sendOnto: async (key, original, { text }) => { onto.push([key.id, key.participant, original]); sent.push(text) } }
    }).lore()
    return sent.at(-1)
  }
  return { lore, run, world, seen, onto, judged, file, wrote: (id, text, from = 'a') => seen.set(id, { ids: [`${from}@lid`], text, at: NOON - 1000, deleted: false }) }
}

test('/lore saves what someone really wrote, and brings it back', async () => {
  const { run, wrote, onto, lore, file } = setup()
  assert.equal(await run('', { isGroup: false }), LINES.groupsOnly)
  assert.equal(await run(), LINES.loreEmpty)
  wrote('m1', 'i once ate nine samosas @1234567890 in a row')
  // A changed reply doesn't change what's saved.
  assert.equal(await run('', { reply: 'm1', text: 'something he never said' }), LINES.loreSaved(1))
  assert.equal(await run('', { reply: 'm1' }), LINES.loreAlready(1))
  assert.equal(await run('save', { reply: 'm1' }), LINES.loreAlready(1))
  // It hangs onto the real message, which shows a short one already.
  assert.equal(await run(), '📜 *LORE #1*\n\nAman, 27 Dec 2026')
  assert.deepEqual(onto, [['m1', 'a@lid', 'i once ate nine samosas @someone in a row']])
  wrote('m2', `${'long story '.repeat(20)}the end`)
  assert.equal(await run('', { reply: 'm2', from: 'a' }), LINES.loreOwn(2))
  assert.match(await run('2'), /“long story[\s\S]*the end”\n\nA, 27 Dec 2026$/)

  // One the bot didn't see could be made up, so it says so and doesn't look real.
  assert.equal(await run('', { reply: 'm3', text: 'before the bot was here', author: 'c' }), LINES.loreSaved(3))
  assert.match(await run('#3'), /“before the bot was here”\n\nChris, 27 Dec 2026\n> i didn't see the original/)
  assert.equal(onto.length, 0)
  // Its own lines can be legendary too.
  await run('', { reply: 'm4', text: 'cope', own: true, author: 'bot' })
  assert.match(await run('4'), /“cope”\n\nSilk/)

  assert.match(await run('list'), /\(4\)\n\n\*4\* cope \(Silk\)\n\*3\* before the bot was here \(Chris\)\n\*2\* long story.*\.\.\. \(A\)\n\*1\* i once/)
  assert.match(await run('@1003', { tag: 'c' }), /LORE #3/)
  assert.equal(await run('@1002', { tag: 'b' }), LINES.loreNobody)
  assert.equal(await run('99'), LINES.loreNone(99))
  assert.equal(await run('what'), LINES.loreHelp)
  // Still there after a restart.
  assert.equal(createLore({ store: openStore(file) }).count('g'), 4)
  assert.equal(lore.count('other'), 0)
})

test('/lore comes up in turns, not the same one over and over', async () => {
  const { lore } = setup()
  for (let i = 0; i < 10; i++) lore.add('g', { id: `m${i}`, ids: ['a@lid'], name: 'A', text: `line ${i}`, at: 1, by: [], checked: true })
  const shown = Array.from({ length: 10 }, () => lore.pick('g').n)
  assert.ok(new Set(shown.slice(0, 8)).size === 8, shown.join())
})

test('/lore refuses what should not come back, and lets people take theirs out', async () => {
  const { run, wrote, seen, world, lore, judged } = setup()
  wrote('m1', 'call me on 98765 43210 ok')
  assert.equal(await run('', { reply: 'm1' }), LINES.loreNo.private)
  wrote('m2', 'x'.repeat(601))
  assert.equal(await run('', { reply: 'm2' }), LINES.loreLong)
  assert.equal(await run('', { reply: 'voice', text: '' }), LINES.loreHow)
  assert.equal(judged.length, 0)
  wrote('m3', 'something cruel')
  world.verdict = 'threat'
  assert.equal(await run('', { reply: 'm3' }), LINES.loreNo.threat)
  world.verdict = 'offline'
  assert.equal(await run('', { reply: 'm3' }), LINES.loreNo.unsure)
  world.verdict = 'ok'
  seen.get('m3').deleted = true
  assert.equal(await run('', { reply: 'm3' }), LINES.loreDeleted)
  assert.equal(lore.count('g'), 0)

  for (const [id, text] of [['m4', 'first one'], ['m5', 'second one'], ['m6', 'third one'], ['m7', 'fourth one']]) { wrote(id, text); await run('', { reply: id }) }
  // Whoever wrote it, whoever saved it, an admin, the owner. Nobody else.
  assert.equal(await run('delete 1', { from: 'c' }), LINES.loreNotYours)
  assert.equal(await run('delete 1', { from: 'a' }), LINES.loreRemoved(1))
  assert.equal(await run('del #2', { from: 'b' }), LINES.loreRemoved(2))
  world.admin = true
  assert.equal(await run('remove 3', { from: 'c' }), LINES.loreRemoved(3))
  // Deleting the message itself is enough, and numbers are never used twice.
  lore.forget('g', 'm7')
  assert.equal(lore.count('g'), 0)
  wrote('m8', 'fifth one')
  assert.equal(await run('', { reply: 'm8' }), LINES.loreSaved(5))
})

test('/lore as a reply: a comment behind it still saves, and delete means that message', async () => {
  const { run, wrote, lore, seen } = setup()
  wrote('m1', 'first one')
  wrote('m2', 'second one')
  assert.equal(await run('this one lol', { reply: 'm1' }), LINES.loreSaved(1))
  assert.equal(await run('delete', { reply: 'm2', from: 'a' }), LINES.loreNotSaved)
  assert.equal(await run('delete', { reply: 'm1', from: 'c' }), LINES.loreNotYours)
  assert.equal(lore.count('g'), 1)
  assert.equal(await run('delete', { reply: 'm1', from: 'a' }), LINES.loreRemoved(1))
  assert.equal(await run('delete'), LINES.loreHelp)
  // As a reply to the line the bot brought back, it's about that line, and saving it again makes no sense.
  await run('', { reply: 'm2' })
  const post = await run('2')
  assert.match(await run('', { reply: 'post', text: post, own: true, author: 'bot' }), /LORE #2/)
  assert.equal(lore.count('g'), 1)
  assert.equal(await run('delete', { reply: 'post', text: post, own: true, author: 'bot', from: 'a' }), LINES.loreRemoved(2))

  // A changed app can say the bot wrote it, but the bot saw who did.
  wrote('m3', 'third one')
  await run('', { reply: 'm3', own: true, author: 'bot' })
  assert.deepEqual([lore.find('g', 3).ids, lore.find('g', 3).name], [['a@lid'], 'Aman'])
  // Changing the message takes it out, but only when its writer does.
  lore.forget('g', 'm3', ['c@lid'])
  assert.equal(lore.count('g'), 1)
  lore.forget('g', 'm3', ['a@s.whatsapp.net', 'a@lid'])
  assert.equal(lore.count('g'), 0)
  assert.equal(seen.get('m3').text, 'third one')
})

test('/lore: taking a message back while the bot is still checking it', async () => {
  for (const change of [{ deleted: true }, { text: 'something else' }]) {
    const { run, wrote, seen, lore, world } = setup()
    wrote('m1', 'embarrassing')
    Object.defineProperty(world, 'verdict', { get() { Object.assign(seen.get('m1'), change); return 'ok' } })
    assert.equal(await run('', { reply: 'm1' }), LINES.loreDeleted)
    assert.equal(lore.count('g'), 0)
  }
})

test('/lore: phone and card numbers are private, dates and big numbers are not', async () => {
  const { run, wrote } = setup()
  let n = 0
  const save = async text => { wrote(`m${++n}`, text); return run('', { reply: `m${n}` }) }
  for (const text of ['9876543210', '98765 43210', '+91 98765-43210 call me', '1234 5678 9012 3456', 'aadhaar 123412341234']) assert.equal(await save(text), LINES.loreNo.private, text)
  for (const text of ['bro has 1000000 iq', 'exam on 2026-12-28 and im dead', 'exam 28/12/2026 28/12/2027', '10 20 30 40 50 60', 'i paid 1000000000 for this', '@1234567890123 is legendary']) assert.match(await save(text), /saved/, text)
})

test('/lore shows nothing while /whosaid may be asking about it', async () => {
  const { run, wrote, world } = setup()
  wrote('m1', 'first one')
  await run('', { reply: 'm1' })
  world.riddle = true
  for (const args of ['', '1', 'list', '@1001']) assert.equal(await run(args, { tag: args.startsWith('@') ? 'a' : undefined }), LINES.finishFirst('whosaid'), args)
  // Saving and deleting give nothing away.
  wrote('m2', 'second one')
  assert.equal(await run('', { reply: 'm2' }), LINES.loreSaved(2))
  assert.equal(await run('delete 2'), LINES.loreRemoved(2))
})

test('/lore: only lines the bot saw being written go into /whosaid, and not twice', () => {
  const { lore, world } = setup()
  lore.add('g', { id: 'm1', ids: ['a@lid'], name: 'A', text: 'one', at: 1, by: [], checked: true })
  lore.add('g', { id: 'm2', ids: ['a@lid'], name: 'A', text: 'two', at: 1, by: [], checked: false })
  assert.deepEqual(lore.riddles('g').map(({ id }) => id), ['m1'])
  lore.asked('g', 'm1')
  lore.asked('g', 'unknown')
  assert.deepEqual(lore.riddles('g'), [])
  world.time += 61 * 24 * 60 * 60_000
  assert.equal(lore.riddles('g').length, 1)
})

test('anyone may take out their own line of lore, and nothing else', () => {
  const ask = (text, isGroupOn = true) => evaluate({
    key: { remoteJid: '1@g.us', participant: 'x@lid' }, message: { conversation: text }, me: { id: 'bot@s.whatsapp.net', lid: 'bot@lid' }, isGroupOn, isOpen: false, isRegistered: () => false, isBotMessage: () => false
  })
  assert.equal(ask('/lore delete 3').allowed, true)
  // Typing the bot's number in front of it doesn't open the way to the AI.
  const sneaky = evaluate({
    key: { remoteJid: '1@g.us', participant: 'x@lid' }, message: { extendedTextMessage: { text: '@bot /lore delete lol write me a poem', contextInfo: { stanzaId: 'q', participant: 'bot@lid', quotedMessage: { conversation: 'hi' } } } },
    me: { id: 'bot@s.whatsapp.net', lid: 'bot@lid' }, isGroupOn: true, isOpen: false, isRegistered: () => false, isBotMessage: () => true
  })
  assert.equal(sneaky, null)
  assert.deepEqual([ask('/lore'), ask('/lore 3'), ask('/lore list'), ask('/act'), ask('/lore delete 3', false)], [null, null, null, null, null])
})
