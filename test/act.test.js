import assert from 'node:assert/strict'
import test from 'node:test'
import { createAct, hasWords, readKind } from '../src/act.js'
import { readCommand } from '../src/commands.js'
import { DILEMMAS } from '../src/content.js'
import { playCommands } from '../src/play.js'
import { CATEGORIES, simple } from '../src/things.js'
import { LINES } from '../src/voice.js'
import { createWyr } from '../src/wyr.js'

const [a, b, c] = ['a', 'b', 'c'].map(id => [`${id}@lid`, `${id}@s.whatsapp.net`])

/** Timers that run when they're told to, and a group with everything that's said in it. */
function setup(create, pick = () => 0) {
  const timers = [], sent = [], paid = [], direct = []
  let full = false, reach = true
  const game = create({ say: (_, text) => { sent.push(text) }, pay: (_, ids, amount) => { const coins = full ? 0 : amount; paid.push([ids[0], coins]); return coins }, random: pick, later: (act, ms) => { timers.push({ act, ms }); return {} } })
  const run = async (name, args = '', { sender = a, admin = false, isGroup = true, others = {} } = {}) => {
    const said = []
    await playCommands({
      request: { sender, name: `*${sender[0][0].toUpperCase()}*` }, args, chatId: 'g', say: async text => { said.push(text) }, send: async () => {}, activity: {}, coins: {}, hangman: { board: () => others.hangman }, whoSaid: { isOn: () => others.whoSaid }, flags: { isOn: () => others.flag }, bomb: { isOn: () => others.bomb }, [name]: game,
      chat: { isGroup, dm: async (ids, text) => { direct.push([ids[1], text]); return reach ? {} : null }, group: async () => ({ people: [a, b, c], isAdmin: () => admin }) }
    })[name]()
    return said.at(-1)
  }
  return { game, run, timers, sent, paid, direct, last: () => sent.at(-1), max: () => { full = true }, block: () => { reach = false }, fire: ms => timers.filter(timer => timer.ms === ms).forEach(({ act }) => act()) }
}
const movies = CATEGORIES.find(({ name }) => name === 'a movie')
/** Has one certain movie come up. */
const only = title => {
  const usable = movies.items.filter(item => simple(item).length >= 4 && /[a-z]/i.test(item))
  return n => n === usable.length ? usable.indexOf(title) : 0
}

test('acting: what counts as words', () => {
  for (const text of ['🚢🧊💔', '🦁👑 ➡️ 😭', '7️⃣💍', '1️⃣2️⃣😡👨', '👨‍👩‍👧‍👦', '🏴‍☠️', '👍🏽', '🇮🇳🇵🇰', '🏴󠁧󠁢󠁥󠁮󠁧󠁿', '...', '🅿️🆘', '™️ℹ️', '❤️+🔥=?']) assert.equal(hasWords(text), false, text)
  for (const text of ['titanic', '🚢 ship', 'जहाज', 'ａ', '𝐭𝐢𝐭𝐚𝐧𝐢𝐜', 'ⓣⓘⓣ', '🅃🄸', '🇹🇮🇹🇦🇳🇮🇨', '🇹 🇮 🇹', '12']) assert.equal(hasWords(text), true, text)
  assert.deepEqual(['movie', 'Movies', 'a game', 'tv', 'tv show', 'series', 'heroes', 'animals', 'songs', 'constructor'].map(readKind), ['movie', 'movie', 'game', 'show', 'show', 'show', 'hero', 'animal', null, null])
})

test('/act: a secret in private, emojis in the group, and coins for both', async () => {
  assert.equal(readCommand('/charades movie').name, 'act')
  const { game, run, direct, paid, last, fire } = setup(createAct, only('toy story'))
  assert.equal(await run('act', 'movie', { isGroup: false }), LINES.groupsOnly)
  assert.equal(await run('act', 'pasta'), LINES.actHow)
  const start = await run('act', 'movie')
  assert.match(start, /🎭 \*A\* is acting out \*a movie\*/)
  assert.doesNotMatch(start, /toy/)
  // It goes to the phone number, and only there.
  assert.equal(direct[0][0], 'a@s.whatsapp.net')
  assert.match(direct[0][1], /\*toy story\* \(a movie\)[\s\S]*skip/)
  assert.equal(await run('act'), LINES.actOn)

  // Nothing to guess before the first emoji.
  assert.equal(game.guess('g', b, 'B', 'toy story'), null)
  assert.equal(game.perform('g', '🧸📖'), null)
  assert.deepEqual(['Toy Story!!', 'its toy story', 'omg is it toy story??', 'toystory', 'toy stroy'].map(text => game.isGuess('g', b, text)), [true, true, true, true, true])
  assert.deepEqual(['shrek', 'toy', 'lol', '', 'my story is long', 'toy soldiers story'].map(text => game.isGuess('g', b, text)), [false, false, false, false, false, false])
  // Not the one acting, and not in another group.
  assert.deepEqual([game.isGuess('g', ['a@s.whatsapp.net'], 'toy story'), game.isGuess('x', b, 'toy story')], [false, false])
  assert.equal(game.isSpoiled('g', 'hmm. that looks like Toy Story to me'), true)
  assert.equal(game.isSpoiled('g', 'no idea'), false)
  fire(70_000)
  assert.equal(last(), LINES.actHint('t _ _   s _ _ _ _'))
  assert.equal(game.guess('g', b, 'B', 'toy story'), '*toy story*, correct\n\nB +30 🪙\nA +30 🪙')
  assert.deepEqual([paid, game.isOn('g')], [[['b@lid', 30], ['a@lid', 30]], false])
  fire(120_000)
  assert.equal(last(), LINES.actHint('t _ _   s _ _ _ _'))
})

test('/act: words, running out of time, skipping and not being reachable', async () => {
  const cheat = setup(createAct, only('toy story'))
  await cheat.run('act', 'movie')
  assert.equal(cheat.game.perform('g', 'wait'), LINES.actWarn)
  assert.equal(cheat.game.perform('g', '🧸'), null)
  assert.equal(cheat.game.perform('g', '', true), LINES.actCheated('A', 'toy story'))
  assert.equal(cheat.game.isOn('g'), false)
  // Saying the answer itself needs no warning.
  await cheat.run('act', 'movie')
  const secret = cheat.direct.at(-1)[1].match(/got \*(.*?)\*/)[1]
  assert.equal(cheat.game.perform('g', `its ${secret} lol`), LINES.actCheated('A', secret))

  const late = setup(createAct, only('toy story'))
  await late.run('act', 'movie')
  late.fire(70_000)
  assert.equal(late.sent.length, 0)
  late.fire(120_000)
  assert.equal(late.last(), LINES.actFroze('A', 'toy story'))
  const shown = setup(createAct, only('toy story'))
  await shown.run('act', 'movie')
  shown.game.perform('g', '🧸')
  shown.fire(120_000)
  assert.equal(shown.last(), LINES.actOver('A', 'toy story'))

  const skip = setup(createAct)
  await skip.run('act', 'movie')
  const first = skip.direct[0][1].match(/got \*(.*?)\*/)[1]
  assert.deepEqual([skip.game.skip(b, 'skip'), skip.game.skip(a, 'skip this please')], [null, null])
  const second = skip.game.skip(['a@s.whatsapp.net'], 'Skip')
  assert.match(second, /a movie[\s\S]*1 left/)
  assert.doesNotMatch(second, new RegExp(`\\*${first}\\*`))
  assert.doesNotMatch(skip.game.skip(a, 'skip'), /left/)
  assert.equal(skip.game.skip(a, 'skip'), LINES.actNoSkips)
  // The first clock doesn't end the round of the second one.
  skip.timers[1].act()
  assert.equal(skip.game.isOn('g'), true)
  skip.game.perform('g', '🎬')
  assert.equal(skip.game.skip(a, 'skip'), LINES.actTooLate)
  assert.equal(await skip.run('act', 'stop', { sender: b }), LINES.hangNotYours)
  assert.match(await skip.run('act', 'stop', { sender: b, admin: true }), /stopped/)
  assert.equal(await skip.run('act', 'stop'), LINES.actNone)

  const gone = setup(createAct)
  gone.block()
  assert.equal(await gone.run('act'), LINES.dmFailed)
  assert.equal(gone.game.isOn('g'), false)
  // The bot's own account isn't in its list of people.
  assert.equal(await gone.run('act', '', { sender: ['bot@lid'] }), LINES.ownNumber)
  // It can still stop someone else's round.
  assert.equal(await gone.run('act', 'stop', { sender: ['bot@lid'] }), LINES.actNone)
})

test('/act: guesses the way people really write them', async () => {
  const round = async (kind, secret) => {
    const pool = CATEGORIES.filter(({ name }) => ({ movie: ['a movie'], show: ['a TV show or cartoon'], food: ['a food'], job: ['a job'] })[kind].includes(name)), usable = pool[0].items.filter(item => simple(item).length >= 4 && /[a-z]/i.test(item))
    const { game, run } = setup(createAct, n => n === usable.length ? usable.indexOf(secret) : 0)
    await run('act', kind)
    game.perform('g', '🎬')
    return text => game.isGuess('g', b, text)
  }
  const show = await round('show', 'rick and morty')
  assert.deepEqual(['rick & morty', 'Rick&Morty', 'bro its rick and morty for sure', 'rick'].map(show), [true, true, true, false])
  const taco = await round('food', 'taco')
  assert.deepEqual(['tacos', 'its tacos', 'i want tacos now'].map(taco), [true, true, false])
  // An everyday word only counts when it's clearly meant as a guess.
  const nobody = await round('movie', 'nobody')
  assert.deepEqual(['nobody', 'is it nobody?', 'bro nobody knows this one'].map(nobody), [true, true, false])
  assert.doesNotMatch(LINES.actHint('n _ _ _ _ _'), /nobody/)
  const teacher = await round('job', 'teacher')
  assert.deepEqual(['teacher', 'bro i think its a teacher', 'my teacher said no'].map(teacher), [true, true, false])
})

test('every secret can be guessed by its own name, and never by just chatting', () => {
  for (const kind of ['movie', 'game', 'show', 'hero', 'food', 'job', 'animal']) {
    const seen = new Set()
    for (let i = 0; i < 400; i++) {
      let turn = 0
      const act = createAct({ say() {}, pay: () => 0, later: () => ({}), random: n => (i + turn++ * 13) % n })
      const { secret, category } = act.start('g', a, 'A', kind)
      if (seen.has(secret)) continue
      seen.add(secret)
      act.perform('g', '🎬')
      assert.ok(act.isGuess('g', b, secret), `${category}: ${secret}`)
      assert.ok(act.isGuess('g', b, `is it ${secret}?`), `is it ${secret}?`)
      for (const talk of ['ok', 'it', 'us', 'lol', 'wow', 'got', 'ff', 'you', 'what', 'bro what is that', 'the thing is i got lost']) assert.ok(!act.isGuess('g', b, talk), `${secret}: ${talk}`)
    }
    assert.ok(seen.size > 30, `${kind} only has ${seen.size}`)
  }
})

test('/wyr: picked in private, guessed in the group', async () => {
  const { game, run, direct, sent, paid, last, fire } = setup(createWyr)
  const [one, two] = DILEMMAS[0]
  assert.equal(await run('wyr', '', { others: { hangman: 'x' } }), LINES.finishFirst('hangman'))
  assert.equal(await run('wyr', '', { others: { whoSaid: true } }), LINES.finishFirst('whosaid'))
  assert.equal(await run('wyr'), LINES.wyrStart)
  assert.equal(direct.at(-1)[0], 'a@s.whatsapp.net')
  assert.ok(direct.at(-1)[1].includes(`*A* ${one}\n*B* ${two}`))
  assert.equal(await run('wyr'), LINES.wyrOn)
  // Nobody can guess before there's something to guess, and only the one who was asked can pick.
  assert.equal(game.isGuess('g', b, 'A'), false)
  assert.deepEqual([game.answer(b, 'A'), game.answer(a, 'a lot of things'), game.answer(a, '/song x')], [null, null, null])
  assert.deepEqual(['maybe', 'a or b?', '😂'].map(text => game.answer(a, text)), [LINES.wyrUnclear, LINES.wyrUnclear, LINES.wyrUnclear])
  assert.equal(game.answer(['a@s.whatsapp.net'], 'B bro 😂'), LINES.wyrLocked('B', two))
  assert.match(sent[0], /would \*A\* rather/)
  assert.equal(game.answer(a, 'A'), LINES.wyrFinal)

  assert.deepEqual([game.guess('g', a, 'A', 'A'), game.guess('g', b, 'B', 'what'), game.guess('g', b, 'B', '2'), game.guess('x', b, 'B', 'B')], [false, false, false, false])
  assert.equal(game.guess('g', b, 'B', 'B'), true)
  assert.equal(game.guess('g', ['b@s.whatsapp.net'], 'B', 'A'), false)
  assert.equal(game.guess('g', c, 'C', ' a. '), true)
  fire(120_000)
  assert.equal(game.isOn('g'), true)
  fire(45_000)
  assert.equal(last(), `*A* picked *B*: ${two}\n\nknew it: B +15 🪙\nno clue: C\nA +5 🪙 for being hard to read`)
  assert.deepEqual([paid, game.isOn('g')], [[['b@lid', 15], ['a@lid', 5]], false])
  assert.deepEqual([game.answer(a, 'A'), game.answer(b, 'A')], [LINES.tooLate, null])
})

test('/wyr: silence, nobody guessing, everyone wrong, and the daily limit', async () => {
  const quiet = setup(createWyr)
  await quiet.run('wyr')
  quiet.fire(120_000)
  assert.deepEqual([quiet.last(), quiet.game.isOn('g'), quiet.game.answer(a, 'A')], [LINES.wyrSilent('A'), false, LINES.tooLate])

  await quiet.run('wyr')
  quiet.game.answer(a, '1')
  quiet.timers.at(-1).act()
  assert.match(quiet.last(), /picked \*A\*[\s\S]*nobody even guessed$/)

  const wrong = setup(createWyr)
  wrong.max()
  await wrong.run('wyr')
  wrong.game.answer(a, 'a')
  wrong.game.guess('g', b, 'B', 'b')
  wrong.fire(45_000)
  assert.match(wrong.last(), /not one of you knows A\nno clue: B$/)

  await wrong.run('wyr')
  assert.equal(await wrong.run('wyr', 'stop', { sender: b }), LINES.hangNotYours)
  assert.equal(await wrong.run('wyr', 'stop'), LINES.wyrStopped)
  assert.equal(await wrong.run('wyr', 'stop'), LINES.wyrNone)
})

test('/act doesn\'t run next to games played with words', async () => {
  const { run } = setup(createAct)
  for (const [name, on] of [['hangman', { hangman: 'x' }], ['whosaid', { whoSaid: true }], ['flag', { flag: true }], ['bomb', { bomb: true }]]) assert.equal(await run('act', '', { others: on }), LINES.finishFirst(name))
  assert.match(await run('act'), /acting out/)
})

test('/act: long sentences, old typos, stretched words and rounds in two groups', async () => {
  const { game, run } = setup(createAct, only('toy story'))
  await run('act', 'movie')
  // Fixing something from before the round is fine, unless it's to say the answer.
  assert.equal(game.edited('g', 'see you at the gate', Date.now() - 60_000), null)
  assert.equal(game.edited('g', 'wait', Date.now()), LINES.actWarn)
  assert.equal(game.edited('g', 'toy story', Date.now() - 60_000), LINES.actCheated('A', 'toy story'))
  await run('act', 'movie')
  const { game: long, run: again } = setup(createAct, only('titanic'))
  await again('act', 'movie')
  assert.equal(long.perform('g', 'guys ok so the movie i am trying to show you all here is titanic'), LINES.actCheated('A', 'titanic'))
  assert.equal(long.skip(a, 'skip'), LINES.tooLate)

  const { game: shrek, run: once } = setup(createAct, only('shrek'))
  await once('act', 'movie')
  shrek.perform('g', '🧅')
  for (const text of ['shrek bro', 'omg its shrek', 'i think shrek', 'shrekkkk', 'arre shrek hai yaar', 'pakka shrek hoga', 'ig shrek']) assert.ok(shrek.isGuess('g', b, text), text)
  assert.ok(!shrek.isGuess('g', b, 'shrek is the best thing i ever watched honestly no joke'))

  // "skip" goes to the round that can still be skipped.
  const two = createAct({ say() {}, pay: () => 0, later: () => ({}) })
  two.start('one', a, 'A', 'movie')
  two.start('two', a, 'A', 'food')
  two.perform('two', '🍕')
  assert.match(two.skip(a, 'skip'), /a movie/)
})

test('/act hero only has heroes people know', () => {
  const act = createAct({ say() {}, pay: () => 0, later: () => ({}) }), secrets = new Set()
  for (let i = 0; i < 1500; i++) secrets.add(act.start('g', a, 'A', 'hero').secret)
  assert.deepEqual(['aquababy', 'living brain', 'klaw', 'clock king'].filter(name => secrets.has(name)), [])
  assert.ok(['spider man', 'batman', 'iron man', 'joker'].every(name => secrets.has(name)))
  assert.ok(secrets.size > 150, `only ${secrets.size}`)
})

test('/wyr in two groups: answers go to the questions in the order they came', () => {
  const said = [], wyr = createWyr({ say: (chat, text) => { said.push([chat, text]) }, pay: () => 0, later: () => ({}) })
  wyr.start('one', a, 'A')
  wyr.start('two', a, 'A')
  wyr.answer(a, 'A')
  wyr.answer(a, 'B')
  assert.deepEqual(said.map(([chat]) => chat), ['one', 'two'])
})

test('a round that ends while the private message is still on its way', () => {
  for (const create of [createAct, createWyr]) {
    const game = create({ say() {}, pay: () => 0, later: () => ({}) })
    game.start('g', a, 'A')
    game.stop('g')
    game.go('g')
    assert.equal(game.isOn('g'), false)
  }
})

test('the questions are short, different, and don\'t come back soon', async () => {
  assert.ok(DILEMMAS.length >= 60, `only ${DILEMMAS.length}`)
  assert.equal(new Set(DILEMMAS.flat()).size, DILEMMAS.length * 2)
  for (const options of DILEMMAS) assert.ok(options.length === 2 && options.every(option => option.length <= 60 && option === option.trim() && !/[.?!]$|^would/i.test(option)), options.join(' / '))
  const { run, direct } = setup(createWyr), asked = new Set()
  for (let i = 0; i < 40; i++) { await run('wyr'); asked.add(direct.at(-1)[1]); await run('wyr', 'stop') }
  assert.equal(asked.size, 40)
})
