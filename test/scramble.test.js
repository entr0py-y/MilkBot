import assert from 'node:assert/strict'
import test from 'node:test'
import { readCommand } from '../src/commands.js'
import { SCRAMBLES, WORDS } from '../src/content.js'
import { playCommands, playScramble, runningGame } from '../src/play.js'
import { createHangman } from '../src/hangman.js'
import { createScramble, SCRAMBLE_ROUNDS, scrambled } from '../src/scramble.js'
import { LINES } from '../src/voice.js'

const sorted = word => [...word].sort().join('')
const words = Object.values(SCRAMBLES).flatMap(list => list.split(' '))

test('every scramble word is there once, and no two are made of the same letters', () => {
  for (const word of words) assert.match(word, /^[a-z]{4,12}$/)
  assert.equal(new Set(words.map(sorted)).size, words.length)
})

test('a group sees no word twice for 40 games of scramble or 400 of hangman, also after restarts', async () => {
  const scrambles = { data: {}, save() {} }, hangs = { data: {}, save() {} }, seen = [], hung = []
  for (let game = 0; game < 40; game++) {
    let timers = []
    const scramble = createScramble({ store: scrambles, later: act => { timers.push(act); return {} } }), tick = async () => { const due = timers; timers = []; for (const act of due) await act() }
    await playCommands({
      request: { sender: ['a@lid'], targets: [] }, args: '', chatId: 'g', send: async () => ({ key: { id: 'm' } }), say: async () => {}, chat: { isGroup: true, group: async () => ({ people: [['a@lid']], isAdmin: () => false }) },
      activity: { nameOf: () => '' }, coins: { earn: () => ({ paid: 0 }) }, scramble, mark() {}
    }).scramble()
    scramble.race.reacted('g', ['a@lid'], 'Asha', 'm', '🔥')
    await tick()
    for (let round = 0; round < SCRAMBLE_ROUNDS; round++) {
      await tick()
      const { word } = scramble.race.current('g')
      seen.push(word)
      playScramble({ scramble, chatId: 'g', sender: ['a@lid'], name: 'Asha', text: word })
    }
    scrambles.data = JSON.parse(JSON.stringify(scrambles.data))
  }
  assert.deepEqual([seen.length, new Set(seen).size], [400, 400])
  for (let game = 0; game < 400; game++) {
    const hangman = createHangman({ store: hangs })
    hangman.start('g', ['a@lid'])
    hung.push(hangman.stop('g'))
    hangs.data = JSON.parse(JSON.stringify(hangs.data))
  }
  assert.equal(new Set(hung).size, 400)
})

test('every hangman word is there once, letters only', () => {
  const all = Object.values(WORDS).flatMap(list => list.split(' '))
  for (const word of all) assert.match(word, /^[a-z]{4,15}$/)
  assert.equal(new Set(all).size, all.length)
})

test('a scrambled word has the same letters, but never the same order', () => {
  for (const word of words) for (let n = 0; n < 30; n++) {
    const mixed = scrambled(word)
    assert.equal(sorted(mixed), sorted(word))
    assert.notEqual(mixed, word)
  }
  // Even when chance leaves every letter where it was.
  assert.equal(scrambled('pizza', n => n - 1), 'izzap')
})

test('/scramble runs ten words that get longer, and pays the best', async () => {
  assert.deepEqual(['/scramble', '/jumble', '/unscramble'].map(text => readCommand(text).name), Array(3).fill('scramble'))
  let timers = []
  const sent = [], marks = [], paid = [], scramble = createScramble({ later: (act, ms) => { timers.push({ act, ms }); return {} } })
  const tick = async () => { const due = timers; timers = []; for (const { act } of due) await act() }
  const send = async content => { sent.push(content); return { key: { id: `m${sent.length}` } } }
  const play = args => playCommands({
    request: { sender: ['a@lid'], name: 'Asha', targets: [] }, args, chatId: 'g', send, say: text => send({ text }), chat: { isGroup: true, group: async () => ({ people: [['a@lid']], isAdmin: () => false }) },
    activity: { nameOf: () => '' }, coins: { earn: (chat, ids, amount) => { paid.push(amount); return { paid: amount } } }, scramble, mark: (chat, ids, name, what) => marks.push(what)
  })
  const say = (text, sender = ['a@lid'], name = 'Asha') => playScramble({ scramble, chatId: 'g', sender, name, text })
  await play('').scramble()
  assert.equal(sent[0].text, LINES.raceIn(LINES.scrambleRace.lobby(SCRAMBLE_ROUNDS, [900, 600, 300]), ['Asha']))
  scramble.race.reacted('g', ['a@lid'], 'Asha', 'm1', '🔥')
  assert.match(sent.at(-1).text, /\*in:\* Asha$/)
  assert.equal(runningGame({ scramble }, 'g'), 'scramble')
  await tick(); await tick()

  // The first one: the letters are there, the word isn't.
  const { word, letters, topic, hint } = scramble.race.current('g')
  assert.equal(sent.at(-1).text, LINES.scrambleRace.round(letters, topic, 1, 10))
  assert.ok(!sent.at(-1).text.toLowerCase().includes(word))
  assert.equal(hint.replace(/ /g, ''), word.slice(0, 2).toUpperCase() + '_'.repeat(word.length - 2))
  // Talking is no guess, and the bot gives nothing away.
  assert.deepEqual([word, `${word.toUpperCase()}!`, `is it ${word}`, 'lol', letters].map(text => scramble.isGuess('g', text)), [true, true, false, false, false])
  assert.deepEqual([`what does ${letters} mean`, 'unscramble it', "what's the word", 'you are slow'].map(text => scramble.asksForHelp('g', text)), [true, true, true, false])
  assert.deepEqual([`obviously ${word}.`, 'no idea'].map(text => scramble.isSpoiled('g', text)), [true, false])
  // Someone who didn't join gets no point, and three wrong orders are enough.
  assert.equal(say(word, ['x@lid'], 'X'), '')
  const wrong = letters.replace(/ /g, '')
  assert.deepEqual([say(wrong), say(wrong), say(wrong), say(word)], ['', '', LINES.scrambleRace.out('Asha'), ''])
  await tick()
  assert.equal(sent.at(-1).text, LINES.scrambleRace.late(word, 1, 10))

  const lengths = [word.length], had = [word]
  for (let round = 2; round <= 10; round++) {
    await tick()
    const { word: next } = scramble.race.current('g')
    lengths.push(next.length)
    had.push(next)
    assert.equal(say(next), LINES.scrambleRace.point(next, 'Asha', round - 1, round, 10))
  }
  assert.ok(lengths.slice(0, 3).every(length => length <= 5) && lengths.slice(3, 7).every(length => length === 6 || length === 7) && lengths.slice(7).every(length => length >= 8), lengths.join())
  assert.equal(new Set(had).size, 10)
  await tick()
  assert.match(sent.at(-1).text, /SCRAMBLE OVER[\s\S]*Asha: \*9\* \(\+900/)
  assert.deepEqual([marks, paid, scramble.isOn('g')], [['scrambleWins', 'played:scramble', 'won:scramble'], [900], false])
})
