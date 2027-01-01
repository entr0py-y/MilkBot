import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { buildPollVoteMessage, decryptMessageAddon, generateWAMessageContent, makeAddonParentLookup } from 'baileys'
import { WORD_PAIRS } from '../src/content.js'
import { createImposter } from '../src/imposter.js'
import { LINES } from '../src/voice.js'

const who = letter => [`${letter}@lid`]
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }

/** A group with its own clock. `strangers` never wrote to the bot, and `unreachable` don't get their word. */
function setup({ strangers = [], unreachable = [], random = () => 0 } = {}) {
  const sent = [], dms = [], paid = [], marks = [], timers = [], world = { time: 0 }, words = new Map()
  const game = createImposter({
    say: async (_, content) => { sent.push(content); return { key: { id: `m${sent.length}` } } },
    dm: async (ids, text) => { if (unreachable.includes(ids[0][0])) return null; dms.push([ids[0][0], text]); words.set(ids[0][0], /word is \*(.+?)\*/.exec(text)?.[1]); return {} },
    knows: ids => !strangers.includes(ids[0][0]), link: () => 'https://wa.me/1?text=word',
    pay: (_, ids, amount) => { paid.push([ids[0][0], amount]); return amount }, mark: (_, ids, name, what) => marks.push(`${name} ${what}`),
    random, now: () => world.time, later: (act, ms) => { timers.push({ at: world.time + ms, act }); return {} }
  })
  const pass = async ms => {
    const until = world.time + ms
    for (;;) {
      await settle()
      const due = timers.filter(({ at }) => at <= until).sort((a, b) => a.at - b.at)[0]
      if (!due) break
      timers.splice(timers.indexOf(due), 1)
      world.time = Math.max(world.time, due.at)
      due.act()
    }
    world.time = until
    await settle()
  }
  const open = async letters => { game.open('g', who(letters[0]), letters[0]); await settle(); for (const letter of letters.slice(1)) game.reacted('g', who(letter), letter, 'm1', '👍'); await settle() }
  const texts = () => sent.filter(({ text, edit }) => text && !edit).map(({ text }) => text)
  const holder = () => /@(\w)[, ]/.exec(texts().findLast(text => /give a clue/.test(text)))[1]
  const clueAll = async rounds => { for (let i = 0; i < rounds; i++) { assert.equal(game.play('g', who(holder()), `thing number${i}`), '✅'); await settle() } }
  const odd = letters => letters.find(letter => letters.filter(other => words.get(other) === words.get(letter)).length === 1)
  return { game, sent, dms, paid, marks, words, pass, open, texts, holder, clueAll, odd, last: () => texts().at(-1) }
}

test('the word pairs are all pairs, and no word comes twice', () => {
  assert.ok(WORD_PAIRS.length > 100)
  assert.ok(WORD_PAIRS.every(pair => pair.length === 2 && pair.every(word => word && word === word.trim() && word === word.toLowerCase())))
  assert.equal(new Set(WORD_PAIRS.flat()).size, WORD_PAIRS.length * 2)
})

test('a whole game: one person has another word, clues go round twice, and voting right pays', async () => {
  const { game, sent, dms, paid, marks, words, open, holder, clueAll, odd, last, pass } = setup()
  await open(['a', 'b', 'c'])
  assert.match(sent.at(-1).text, /\*in:\* a, b, c/)
  assert.ok(sent.at(-1).edit)
  assert.equal(game.go('g'), true)
  await settle()
  assert.equal(dms.length, 3)
  const imposter = odd(['a', 'b', 'c']), others = ['a', 'b', 'c'].filter(letter => letter !== imposter)
  assert.equal(new Set(words.values()).size, 2)
  // The word itself never shows up in the group, and nobody hears there that it's them.
  assert.ok(!sent.some(({ text = '' }) => [...words.values()].some(word => text.includes(word))))

  const first = holder(), second = ['a', 'b', 'c'].find(letter => letter !== first)
  assert.equal(game.isInput('g', who(second), 'round'), false)
  assert.deepEqual(['/coins', 'wait', 'hmm', '😂', 'a clue that is far too long to be one'].map(text => game.isInput('g', who(first), text)), [false, false, false, false, false])
  assert.equal(game.play('g', who(first), `it's ${words.get(first).toUpperCase()}!`), '❌')
  assert.equal(game.play('g', who(first), 'cheesy'), '✅')
  await settle()
  assert.notEqual(holder(), first)
  assert.equal(game.play('g', who(holder()), 'Cheesy!'), '🔁')
  await clueAll(5)
  assert.match(sent.findLast(({ text }) => text).text, /WHO IS IT\?[\s\S]*1\. \*/)
  const { poll } = sent.at(-1)
  assert.deepEqual([poll.values.length, poll.selectableCount], [3, 1])

  // One votes in the poll, and the others by number. Nobody can vote for themselves.
  const at = letter => poll.values.findIndex(option => option.endsWith(` ${letter}`)), hash = option => createHash('sha256').update(option).digest('hex')
  assert.equal(game.voted('g', 'other', who(others[0]), [hash(poll.values[at(imposter)])]), false)
  assert.equal(game.voted('g', `m${sent.length}`, who('z'), [hash(poll.values[0])]), false)
  assert.equal(game.voted('g', `m${sent.length}`, who(others[0]), [hash(poll.values[at(imposter)])]), true)
  assert.equal(game.play('g', who(others[1]), String(at(others[1]) + 1)), '❌')
  assert.equal(game.play('g', who(others[1]), String(at(imposter) + 1)), '🗳️')
  assert.equal(game.isOn('g'), true)
  assert.equal(game.play('g', who(imposter), String(at(others[0]) + 1)), '🗳️')
  await settle()
  assert.equal(game.isOn('g'), false)
  assert.match(last(), new RegExp(`caught\\. it was @${imposter}`))
  assert.deepEqual(paid.sort(), others.map(letter => [letter, 450]).sort())
  assert.ok(marks.includes(`${others[0]} imposterWins`) && !marks.includes(`${imposter} imposterWins`) && marks.includes(`${imposter} played:imposter`))
  // Nothing that was still waiting starts it again.
  const count = sent.length
  await pass(10 * 60_000)
  assert.equal(sent.length, count)
})

test('the imposter gets away with a tie, with nobody voting, and when a vote was taken back', async () => {
  for (const kind of ['tie', 'none', 'back']) {
    const { game, sent, paid, open, clueAll, odd, last, pass } = setup(), all = ['a', 'b', 'c', 'd']
    await open(all)
    game.go('g'); await settle()
    await clueAll(8)
    const imposter = odd(all), others = all.filter(letter => letter !== imposter), { values } = sent.at(-1).poll, at = letter => values.findIndex(option => option.endsWith(` ${letter}`))
    const hash = createHash('sha256').update(values[at(imposter)]).digest('hex'), pollId = `m${sent.length}`
    if (kind === 'tie') { game.play('g', who(others[0]), String(at(imposter) + 1)); game.play('g', who(others[1]), String(at(others[0]) + 1)) }
    if (kind === 'back') { game.voted('g', pollId, who(others[0]), [hash]); game.voted('g', pollId, who(others[0]), []) }
    await pass(60_000)
    assert.match(last(), /got away with it/, kind)
    assert.deepEqual(paid, [[imposter, 900]], kind)
  }
})

test('people who never wrote to the bot do that first, and only then does anyone get a word', async () => {
  const { game, dms, last, open, pass, holder } = setup({ strangers: ['b', 'd'] })
  await open(['a', 'b', 'c', 'd'])
  await pass(60_000)
  assert.match(last(), /@b, @d text me anything in private[\s\S]*wa\.me/)
  assert.equal(dms.length, 0)
  assert.equal(game.heard(who('z'), 'word'), null)
  assert.equal(game.heard(who('b'), 'hi'), LINES.imposterReady)
  await pass(59_000)
  assert.equal(dms.length, 0)
  // d never does, and the others play without them.
  await pass(1000)
  assert.deepEqual(dms.map(([letter]) => letter).sort(), ['a', 'b', 'c'])
  assert.ok(holder())
  // Asking again gets the word again, and anything else is for the rest of the bot.
  assert.match(game.heard(who('b'), 'word'), /your word is/)
  assert.equal(game.heard(who('b'), 'what is 2+2'), null)
})

test('it does not start with too few people, or when the words do not arrive', async () => {
  const few = setup()
  await few.open(['a', 'b'])
  assert.equal(few.game.go('g'), false)
  // Taking the reaction back lets someone out again, but not whoever started it.
  few.game.reacted('g', who('b'), 'b', 'm1', '')
  few.game.reacted('g', who('a'), 'a', 'm1', '')
  await few.pass(60_000)
  assert.deepEqual([few.last(), few.game.isOn('g'), few.dms.length], [LINES.imposterFew(3), false, 0])
  const broken = setup({ unreachable: ['a', 'b'] })
  await broken.open(['a', 'b', 'c', 'd'])
  broken.game.go('g'); await settle()
  assert.deepEqual([broken.last(), broken.game.isOn('g')], [LINES.imposterNoDm, false])
})

test('someone who says nothing is skipped, and with five people there is one round', async () => {
  const { game, sent, open, pass } = setup()
  await open(['a', 'b', 'c', 'd', 'e'])
  game.go('g'); await settle()
  await pass(5 * 45_000)
  assert.equal(sent.findLast(({ text }) => text).text.match(/said nothing/g).length, 5)
  assert.ok(sent.at(-1).poll)
})

test('a real encrypted vote is read, also when it only has the hidden id and the poll knows the number', async () => {
  const { game, sent, open, clueAll, odd } = setup(), all = ['a', 'b', 'c']
  await open(all)
  game.go('g'); await settle()
  await clueAll(6)
  // As in the bot: the poll it sent is kept, and the library finds its secret there.
  const pollId = `m${sent.length}`, message = await generateWAMessageContent(sent.at(-1), {}), { values } = sent.at(-1).poll
  const secret = message.messageContextInfo.messageSecret, target = { remoteJid: 'g@g.us', id: pollId, fromMe: true }
  const me = { id: '900:3@s.whatsapp.net', lid: '901:3@lid' }, at = values.findIndex(option => option.endsWith(` ${odd(all)}`))
  for (const [voter, creator] of [['b@lid', '901@lid'], ['b@lid', '900@s.whatsapp.net']]) {
    const vote = buildPollVoteMessage({ key: target, selectedOptions: [values[at]] }, secret, { originalSender: creator, addonSender: voter })
    const read = await decryptMessageAddon({ key: { remoteJid: 'g@g.us', id: 'v', fromMe: false, participant: voter }, message: vote }, { me, getParent: makeAddonParentLookup(async key => key.id === pollId ? message : undefined), lidMapping: { getPNForLID: async () => null, getLIDForPN: async () => null } })
    assert.equal(read.ok, true, read.reason)
    assert.deepEqual([read.targetKey.id, read.message.selectedOptions.map(option => Buffer.from(option).toString('hex'))], [pollId, [createHash('sha256').update(values[at]).digest('hex')]])
  }
})
