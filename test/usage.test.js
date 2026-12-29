import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { renderSheet } from '../src/board.js'
import { createCoins } from '../src/coins.js'
import { readCommand, runCommand } from '../src/commands.js'
import { createStones } from '../src/stones.js'
import { openStore } from '../src/store.js'
import { countPeople, createUsage } from '../src/usage.js'

const dir = mkdtempSync(path.join(tmpdir(), 'usage-'))
after(() => rmSync(dir, { recursive: true, force: true }))

test('someone with several ids is one person', () => {
  assert.equal(countPeople([]), 0)
  assert.equal(countPeople([['a'], ['b'], ['a', 'c'], ['c', 'd'], ['e']]), 3)
  assert.equal(countPeople([['a'], ['b'], ['b', 'a']]), 1)
})

test('usage is counted, kept over a restart, and today starts again every day', () => {
  const file = path.join(dir, 'usage.json')
  let time = new Date(2026, 11, 28, 12).getTime()
  const open = () => createUsage({ store: openStore(file), now: () => time })
  const usage = open()
  usage.ran('flag', ['a@lid'])
  usage.ran('flag', ['a@lid', '1@s.whatsapp.net'])
  usage.ran('song', ['b@lid'])
  usage.talked(['c@lid'])
  usage.sent({ sticker: 'x' })
  usage.sent({ text: 'x' })
  usage.save()
  time += 86_400_000
  const again = open()
  again.ran('flac', ['1@s.whatsapp.net'])
  const all = again.totals([['b@lid'], ['old@lid']])
  assert.deepEqual([all.users, all.commands, all.today, all.chats, all.sent, all.stickers, all.songs], [4, 4, 1, 1, 2, 1, 2])
  assert.deepEqual(all.top[0], { name: 'flag', count: 2 })
  assert.deepEqual([all.best, all.since], [{ day: '2026-12-28', count: 3 }, '2026-12-28'])
})

test('commands from before the counting come back from other records, once', () => {
  const stones = createStones({ store: openStore(path.join(dir, 'past.json')) })
  for (const [who, times] of [['a@lid', 3], ['b@lid', 2]]) for (let i = 0; i < times; i++) stones.mark('g', [who], who, 'played:flag')
  for (const what of ['betsWon', 'betsLost', 'robFails', 'quotes', 'played:bomb']) stones.mark('g', ['a@lid'], 'a', what)
  const { ran } = stones.totals()
  assert.deepEqual(ran, { flag: 3, bet: 2, rob: 1, quote: 1 })
  const file = path.join(dir, 'past-usage.json'), usage = createUsage({ store: openStore(file) })
  usage.ran('flag', ['a@lid'])
  usage.remember({ ...ran, daily: 4 })
  usage.save()
  const again = createUsage({ store: openStore(file) })
  again.remember({ flag: 50 })
  const all = again.totals()
  assert.deepEqual([all.commands, all.before, all.today, all.best.count], [11, 10, 1, 1])
})

test('/globalstat adds everything up, names nobody, and only counts people who may use the bot', async () => {
  writeFileSync(path.join(dir, 'coins.json'), JSON.stringify({ everyone: [{ ids: ['a@lid'], coins: 1500, daily: '2026-12-01' }, { ids: ['victim@lid'], coins: 100, robbedAt: 5 }] }))
  const coins = createCoins(path.join(dir, 'coins.json')), stones = createStones({ store: openStore(path.join(dir, 'stones.json')) })
  stones.mark('g', ['p@lid'], 'Priya', 'flagWins')
  stones.mark('g', ['quiet@lid'], 'Quiet', 'messages', 1234)
  const usage = createUsage({ store: openStore(path.join(dir, 'usage2.json')) })
  const sent = [], drawn = []
  const run = async (text, request = {}, draw) => {
    sent.length = 0
    await runCommand({
      command: readCommand(text), request: { sender: ['me@lid'], quotedText: '', attachments: [], ...request }, chatId: 'g', send: async content => { sent.push(content) },
      chat: { isGroup: true, group: async () => ({ isAdmin: () => false }), me: ['bot@lid'], botName: 'Milk', draw }, state: { groups: () => [{ jid: '1', name: 'Secret Group' }] }, coins, stones, usage, poke: { players: () => [['trainer@lid']] }
    })
    return sent[0]
  }
  assert.equal(await run('/ping', { sender: ['stranger@lid'], allowed: false }), undefined)
  await run('/ping')
  const { text } = await run('/globalstats')
  // me, a, p and the trainer. Not who was only robbed, only wrote, or isn't allowed.
  for (const line of ['people used me: *4*', 'groups: *1*', 'commands run: *2*', 'games to play: *11*', 'coins going around: *1,600*']) assert.ok(text.includes(line), `${line}\n${text}`)
  assert.doesNotMatch(text, /Priya|Quiet|Secret|@|stickers|messages seen/)

  for (const line of text.split('\n').slice(1, 6)) assert.match(line, /^\p{Extended_Pictographic}/u)

  const getEmoji = process.env.SHOW ? undefined : async list => new Map(list.map(each => [each, '<circle cx="18" cy="18" r="18"/>']))
  const { image, caption } = await run('/globalstat', {}, async data => { drawn.push(data); return renderSheet({ ...data, name: data.names[0], getEmoji }) })
  assert.ok(image.length > 1000)
  // No emoji drawings, but still a picture.
  assert.ok((await renderSheet({ ...drawn[0], name: 'Milk', getEmoji: async () => { throw new Error('offline') } })).length > 1000)
  assert.match(caption, /most used/)
  assert.deepEqual([drawn[0].ids, drawn[0].names, drawn[0].rows.length], [['bot@lid'], ['Milk'], 6])
  if (process.env.SHOW) writeFileSync(process.env.SHOW, image)
})
