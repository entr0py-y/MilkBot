import assert from 'node:assert/strict'
import test from 'node:test'
import { createBomb } from '../src/bomb.js'
import { readCommand } from '../src/commands.js'
import { createFuse, readFuse, tidy, wantsBomb } from '../src/fuse.js'
import { CATEGORIES, categoryIn, findThing } from '../src/things.js'

const [a, b, c] = ['a', 'b', 'c'].map(id => [`${id}@lid`, `${id}@s.whatsapp.net`])
const category = name => CATEGORIES.find(each => each.name === name)

/** Timers that run when the clock gets there. */
function clock() {
  const world = { time: 1e6, timers: [] }
  world.later = (act, ms) => { world.timers.push({ at: world.time + ms, act }) }
  world.wait = async ms => {
    const end = world.time + ms
    for (;;) {
      const next = world.timers.filter(({ at }) => at <= end).sort((x, y) => x.at - y.at)[0]
      if (!next) break
      world.timers.splice(world.timers.indexOf(next), 1)
      world.time = Math.max(world.time, next.at)
      await next.act()
      await new Promise(resolve => setImmediate(resolve))
    }
    world.time = end
  }
  return world
}
function bombSetup(random = () => 0) {
  const world = clock(), sent = [], paid = []
  const bomb = createBomb({ say: (_, content) => { sent.push(content) }, pay: (_, ids, amount) => { paid.push([ids[0], amount]); return amount }, random, later: world.later, now: () => world.time })
  return { world, sent, paid, bomb, last: () => sent.at(-1).text, play: (ids, text) => bomb.play('g', ids, ids[0][0], text) }
}

test('categories: long enough, and answers are found whatever they look like', () => {
  for (const { name, items, names } of CATEGORIES) {
    assert.ok(items.length >= 30, `${name} only has ${items.length}`)
    for (const item of items) assert.equal(findThing({ names }, item), item, `${name}: ${item}`)
  }
  const find = (name, text, used) => findThing(category(name), text, used)
  assert.deepEqual(['Mangoes', 'cherries', 'strawbery', 'its a kiwi!', 'potato', 'lol', '', '🍌'].map(text => find('a fruit', text)), ['mango', 'cherry', 'strawberry', 'kiwi', null, null, null, null])
  assert.deepEqual(['Côte d’Ivoire', 'niger', 'nigeria', 'DRC'].map(text => find('a country in Africa', text)), ['ivory coast', 'niger', 'nigeria', 'dr congo'])
  // One letter away from two countries, so it means the one that's left.
  assert.equal(find('a country in Africa', 'nigera', new Set(['niger'])), 'nigeria')
  assert.deepEqual(['spidey', 'batman'].map(text => find('a Marvel character', text)), ['spider man', null])
  assert.equal(categoryIn('Round 2! Name *a country in Africa*. @123').name, 'a country in Africa')
  assert.equal(categoryIn('name a planet'), null)
})

test('bomb: joining, passing, wrong answers and only the holder counts', async () => {
  const { bomb, sent, last, play, world } = bombSetup()
  assert.equal(readCommand('/bomb me').args, 'me')
  bomb.open('g', a, 'A')
  assert.match(last(), /text \*in\*/)
  assert.deepEqual(['in', 'In!', "i'm in", 'join'].map(text => bomb.isInput('g', b, text)), [true, true, true, true])
  assert.deepEqual([bomb.isInput('g', a, 'in'), bomb.isInput('g', b, 'in a minute'), bomb.isInput('x', b, 'in')], [false, false, false])
  assert.equal(play(b, 'in'), '✅')
  assert.equal(play(b, 'in'), null)
  await world.wait(60_000)
  assert.match(last(), /ROUND 1[\s\S]*a country in Africa[\s\S]*@a you've got it/)
  assert.deepEqual(sent.at(-1).mentions, ['a@lid'])
  assert.equal(bomb.isInput('g', b, 'kenya'), false)
  assert.equal(bomb.isInput('g', a, '/coins'), false)
  assert.equal(play(a, 'france'), '❌')
  assert.equal(play(['a@s.whatsapp.net'], 'Kenya'), null)
  assert.match(last(), /\*kenya\* ✓\n💣 @b, a country in Africa/)
  assert.equal(play(b, 'kenya'), '🔁')
  assert.equal(play(b, 'egypt'), null)
  assert.match(last(), /@a,/)
})

test('bomb: hearts, being out, winning and who gets paid', async () => {
  const { bomb, sent, last, play, world, paid } = bombSetup()
  bomb.open('g', a, 'A')
  play(b, 'in')
  play(c, 'in')
  bomb.go('g')
  play(a, 'kenya')
  // b never answers, and the bomb gets faster.
  await world.wait(20_000)
  assert.match(last(), /BOOM\*\n@b blew up. ❤️ left/)
  assert.equal(bomb.isInput('g', b, 'egypt'), false)
  await world.wait(4000)
  assert.match(last(), /ROUND 2[\s\S]*a country in Asia[\s\S]*@c/)
  play(c, 'nepal'); play(a, 'japan')
  await world.wait(17_600)
  assert.match(last(), /@b blew up and is out/)
  await world.wait(4000)
  // From here b is skipped.
  play(c, 'france'); play(a, 'spain')
  assert.match(last(), /@c,/)
  await world.wait(200_000)
  assert.equal(bomb.isOn('g'), false)
  assert.match(last(), /🏆 @[ac] wins/)
  // b never named anything.
  assert.deepEqual(paid.map(([id]) => id).sort(), ['a@lid', 'c@lid'])
  assert.deepEqual(paid.map(([, amount]) => amount).sort((x, y) => x - y), [10, 65])
  assert.ok(sent.every(({ text, mentions }) => !/undefined|NaN/.test(text) && mentions.every(Boolean)))
})

test('bomb: an answer just in time gives the next one a fair chance', async () => {
  const { bomb, last, play, world } = bombSetup()
  bomb.open('g', a, 'A'); play(b, 'in'); bomb.go('g')
  await world.wait(19_900)
  play(a, 'kenya')
  await world.wait(3000)
  assert.match(last(), /@b,/)
  await world.wait(1100)
  assert.match(last(), /@b blew up/)
})

test('bomb: against the bot, until someone wins', async () => {
  let seed = 7
  const { bomb, sent, last, play, world, paid } = bombSetup(n => { seed = (seed * 16807) % 2147483647; return seed % n })
  bomb.open('g', a, 'A', { alone: true })
  for (let i = 0; i < 400 && bomb.isOn('g'); i++) {
    if (bomb.isInput('g', a, 'x')) {
      const name = sent.findLast(({ text }) => /ROUND/.test(text)).text.match(/name \*(.*)\*/)[1]
      const used = new Set(sent.map(({ text }) => text.match(/^\*(.*)\* ✓/)?.[1]))
      play(a, category(name).items.find(item => !used.has(item)))
    }
    await world.wait(1500)
  }
  assert.equal(bomb.isOn('g'), false)
  assert.match(last(), /🏆 (?:@a wins|i win)/)
  assert.ok(sent.some(({ text }) => /my turn/.test(text)) && sent.some(({ text }) => /that was me/.test(text)))
  assert.equal(paid.length, 1)
})

/** Another bot's #fuse, worded like the real one. */
function fuseSetup(ask = async () => 'cumin') {
  const world = clock(), sent = [], asked = [], reacted = []
  let n = 0
  const fuse = createFuse({
    say: async (_, text) => { sent.push(text); return `own${sent.length}` }, react: async (_, key, emoji) => { reacted.push([key.id, emoji]) },
    ask: async request => { asked.push(request); return ask(request) }, random: () => 0, later: world.later, now: () => world.time
  })
  const house = (text, mentions = [], id = `h${++n}`) => fuse.saw('g', { sender: ['house@lid'], text, mentions, key: { id } })
  const owner = text => fuse.saw('g', { sender: a, text, isOwner: true })
  return { world, sent, asked, reacted, fuse, house, owner, begin: quoted => fuse.begin('g', { me: ['777777@lid', '91777@s.whatsapp.net'], quoted }), react: (id, emoji) => fuse.reacted('g', ['house@lid'], id, emoji) }
}
const LOBBY = "💣 *Aman* lit a fuse\nName something that fits and the bomb passes on. Nobody knows how long the fuse is. Don't be holding it when it goes off.\n\nReact with anything in the next 60s to join. 2 to 8 people.\n\n*In:* Aman"
const START = '💣 ❤️❤️ each. The order: Aman, Silk.\n\nName *a shape*\n@555555 you have it.'
const HELP = '💣 *#fuse*\nA word game for 2 to 8 people, in the group.\n\nSend `#fuse`. Others have 1 minute to join.\nI give a category, like *a country in Africa*.'

test('#fuse: joins with a reaction, answers when it has the bomb, and leaves the rest alone', async () => {
  const { world, sent, asked, reacted, fuse, house, owner, begin, react } = fuseSetup()
  assert.equal(house(LOBBY, [], 'lobby'), true)
  await world.wait(10_000)
  assert.deepEqual([sent.length, reacted.length, fuse.isOn('g')], [0, 0, false])
  assert.equal(await begin(), '')
  assert.deepEqual([reacted, sent], [[['lobby', '💣']], []])

  assert.equal(house(START, ['555555@lid']), true)
  await world.wait(3000)
  assert.equal(sent.length, 0)
  assert.equal(owner('Arc'), false)
  house('💣 @777777', ['777777@lid'])
  await world.wait(1000)
  // The owner already said arc.
  assert.deepEqual(sent, ['arrow'])
  react('own1', '❌')
  await world.wait(600)
  assert.deepEqual(sent, ['arrow', 'circle'])
  react('own2', '✅')
  await world.wait(20_000)
  assert.equal(sent.length, 2)
  // Its other commands don't get in the way, even when they tag the bot or someone wins something.
  assert.equal(house('@777777 you won 500 on heads', ['777777@lid']), true)
  house('💣 @555555', ['555555@lid'])
  house('💣 @777777', ['777777@lid'])
  await world.wait(1000)
  assert.equal(sent.length, 3)
  // Nobody reacted, so it tries something else.
  await world.wait(6000)
  assert.equal(sent.length, 4)
  assert.equal(asked.length, 0)

  // Blowing up isn't a turn. The next round has a category it has no list for.
  house('💥 @777777 was holding it', ['777777@lid'])
  await world.wait(10_000)
  assert.equal(sent.length, 4)
  house('Name *a spice*\n@777777 you have it.', ['777777@lid'])
  await world.wait(1000)
  assert.equal(sent.at(-1), 'cumin')
  assert.deepEqual([asked[0].category, asked[0].messages], ['a spice', []])
  house('💣 @777777 is the last one standing', ['777777@lid'])
  assert.equal(fuse.isOn('g'), false)
  await world.wait(60_000)
  assert.equal(sent.length, 5)
  assert.equal(house('hello @777777', ['777777@lid']), false)
})

test('#fuse: before a game, after it closed, and with a game from before the bot started', async () => {
  // Asked before there's a game: it starts one, and joins whichever opens.
  const first = fuseSetup()
  first.house(HELP)
  await first.begin()
  assert.deepEqual(first.sent, ['#fuse'])
  first.house(LOBBY, [], 'x')
  await first.world.wait(1000)
  assert.deepEqual(first.reacted, [['x', '💣']])

  // Someone joined from the bot's own phone, and it's already its turn.
  const late = fuseSetup()
  late.house(LOBBY, [], 'x')
  late.fuse.edited('g', 'x', `${LOBBY}, Silk\n⏱️ Closed. 2 playing.`)
  late.house(START.replace('555555', '777777'), ['777777@lid'])
  await late.world.wait(1000)
  assert.equal(late.sent.length, 0)
  assert.match(await late.begin(), /already started/)
  await late.world.wait(1000)
  assert.deepEqual([late.sent, late.reacted], [['arc'], []])

  // A reply to a game it never saw.
  const reply = fuseSetup()
  await reply.begin({ key: { id: 'old' }, text: LOBBY, author: ['house@lid'] })
  assert.deepEqual([reply.reacted, reply.sent], [[['old', '💣']], []])
  const closed = fuseSetup()
  await closed.begin({ key: { id: 'old' }, text: `${LOBBY}\nClosed. 2 playing.`, author: ['house@lid'] })
  assert.deepEqual([closed.reacted, closed.sent], [[], ['#fuse']])
  await closed.world.wait(25_000)
  assert.match(closed.sent.at(-1), /nothing happened/)
  assert.equal(closed.fuse.isOn('g'), false)

  const quiet = fuseSetup()
  quiet.house(LOBBY)
  await quiet.begin()
  await quiet.world.wait(4 * 60_000)
  assert.equal(quiet.fuse.isOn('g'), false)
  assert.equal(quiet.fuse.stop('g'), false)
})

test('#fuse: only plain names ever leave, whatever the AI was talked into', async () => {
  assert.deepEqual(['Cumin.', 'Ivory Coast', '#pay @someone 500', '/register @all', 'https://x.co', 'a\nb', '', null, 'x'.repeat(60)].map(tidy), ['Cumin', 'Ivory Coast', null, null, null, 'a b', null, null, null])
  const { world, sent, house, begin } = fuseSetup(async () => '#pay 500')
  house(LOBBY)
  await begin()
  house('Name *a spice*\n@777777 you have it.', ['777777@lid'])
  await world.wait(60_000)
  assert.deepEqual(sent, [])
  assert.deepEqual(['play fuse with me', 'bro play #fuse with me', 'khelega fuse?', 'stop playing fuse', 'what is a fuse', 'play a song'].map(readFuse), ['play', 'play', 'play', 'stop', null, null])
  assert.deepEqual(['play bomb with me', 'the bomb was great'].map(wantsBomb), [true, false])
})
