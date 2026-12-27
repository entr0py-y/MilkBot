import assert from 'node:assert/strict'
import test from 'node:test'
import { createBot } from '../src/bot.js'
import { readCommand, readUnknown, suggestionsFor } from '../src/commands.js'
import { createLimit } from '../src/limit.js'
import { LINES } from '../src/voice.js'

const say = (text, isOwner = false) => { const unknown = readUnknown(text); return unknown && suggestionsFor(unknown, isOwner) }

test('a mistyped command gets the closest one, with what was typed behind it', () => {
  for (const [typed, meant] of Object.entries({
    '/hangmn': '/hangman', '/hlep': '/help', '/stikcer': '/sticker', '/cion': '/coins', '/wry': '/wyr', '/qoute': '/quote', '/lor': '/lore', '/tag-all': '/tagall',
    '/pol goa | manali': '/poll goa | manali', '/songs tum hi ho': '/song tum hi ho', '/dowload https://x.co/a': '/download https://x.co/a',
    '/bet50': '/bet 50', '/pick3 clowns': '/pick 3 clowns', '/info?': '/info', '/hangman!': '/hangman', '/ hangman': '/hangman',
    // Not the letters, but the meaning.
    '/leaderboard': '/rich', '/steal': '/rob', '/ban @123456789': '/remove', '/set hinglish': '/language hinglish', '/commands': '/help',
    // Numbers of people who were tagged aren't repeated.
    '/shipp @123456789 @987654321': '/ship'
  })) assert.deepEqual(say(typed), [meant], typed)
  // Every suggestion has to be a real command.
  for (const typed of ['/hangmn', '/crd', '/pakc', '/dek', '/ban', '/achievements', '/charads', '/kik']) for (const line of say(typed)) assert.ok(readCommand(line), `${typed} -> ${line}`)
  assert.deepEqual(['/asdfgh', '/truth', '/', '/zzz top'].map(text => say(text)), [[], [], [], []])
  assert.ok(say('/bed').length <= 2)
})

test('owner commands are only suggested to the owner', () => {
  assert.deepEqual([say('/updte'), say('/regster')], [[], []])
  assert.deepEqual([say('/updte', true), say('/regster card', true)], [['/update'], ['/register card']])
})

test('real commands and normal writing are no mistakes', () => {
  for (const text of ['/hangman', '/bet 50', '/deck', '/mp3', '/claim spiderman', '/register', '/r card', '/registered', '/r/india', '/home/x', '/10', '/10 bro', '//', '/?', '/ yaar kya', '/srs', '/j', 'use /hangmn', 'hello', '']) assert.equal(readUnknown(text), null, text)
})

test('the bot answers a mistyped command once per try, without the AI, and with a limit', async () => {
  const sent = [], handle = createBot({ gemini: {}, state: {}, limit: createLimit() })
  const ask = prompt => handle({ chatId: 'g', chat: { isGroup: true }, send: async ({ text }) => { sent.push(text) }, download: async () => {}, request: { prompt, unknown: readUnknown(prompt), command: null, allowed: true, addressed: true, isOwner: false, sender: ['a@lid'], attachments: [], quotedText: '' } })
  await ask('/hangmn')
  await ask('/asdfgh')
  assert.deepEqual(sent, ['did you mean `/hangman`?', LINES.didYouMean([])])
  assert.match(sent[1], /did you mean `\/help`\?/)
  for (let i = 0; i < 10; i++) await ask('/asdfgh')
  assert.deepEqual([sent.length, sent.at(-1)], [6, LINES.slowDown])
})
