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

/** Another bot's #fuse, as far as its help text describes it. The exact wording is a guess. */
function fuseSetup(ask = async () => 'cumin') {
  const world = clock(), sent = [], asked = []
  const fuse = createFuse({ say: async (_, text) => { sent.push(text) }, ask: async request => { asked.push(request); return ask(request) }, random: () => 0, later: world.later, now: () => world.time })
  const house = (text, mentions = []) => fuse.saw('g', { sender: ['house@lid'], text, mentions })
  return { world, sent, asked, fuse, house, begin: () => fuse.begin('g', { me: ['777777@lid', '91777@s.whatsapp.net'], name: 'Silk' }) }
}
const LOBBY = '💣 *FUSE* starts in 1 minute. Send `#join` to join'

test('#fuse: starts one, answers only on its turn, and tries again when it was wrong', async () => {
  const { world, sent, asked, fuse, house, begin } = fuseSetup()
  assert.equal(house(LOBBY.replace('FUSE', 'x')), false)
  await world.wait(60_000)
  await begin()
  assert.deepEqual(sent, ['#fuse'])
  assert.equal(house(LOBBY), true)
  house('Name *a country in Africa*. @555555 you start', ['555555@lid'])
  await world.wait(3000)
  assert.equal(sent.length, 1)
  assert.equal(fuse.saw('g', { sender: a, text: 'Algeria' }), false)
  house('✅ @555555 Algeria. 💣 @777777', ['555555@lid', '777777@lid'])
  await world.wait(2000)
  assert.equal(sent.at(-1), 'angola')
  // No reaction means it didn't count.
  await world.wait(6000)
  assert.equal(sent.at(-1), 'benin')
  house('✅ Benin. 💣 @555555', ['555555@lid'])
  await world.wait(20_000)
  assert.equal(sent.length, 3)
  assert.equal(asked.length, 0)
  // A category it has no list for goes to the AI, and the old one is forgotten.
  house('💥 @555555 is down to ❤️. Next: *a spice*. @777777', ['555555@lid', '777777@lid'])
  await world.wait(1000)
  assert.equal(sent.at(-1), 'cumin')
  assert.deepEqual(asked[0].messages.length, 1)
  house('🏆 @777777 wins 3,000', ['777777@lid'])
  assert.equal(fuse.isOn('g'), false)
  await world.wait(60_000)
  assert.equal(sent.length, 4)
  assert.equal(house('hello @777777', ['777777@lid']), false)
})

test('#fuse: joins an open game, and never waits forever', async () => {
  const open = fuseSetup()
  open.house(LOBBY)
  await open.world.wait(10_000)
  await open.begin()
  assert.deepEqual(open.sent, ['#join'])

  // The help text is no open game.
  const help = fuseSetup()
  help.house('💣 *#fuse*\nA word game. Send `#fuse`. Others have 1 minute to join.')
  await help.begin()
  assert.deepEqual(help.sent, ['#fuse'])
  await help.world.wait(25_000)
  assert.match(help.sent.at(-1), /nothing happened/)
  assert.equal(help.fuse.isOn('g'), false)

  const quiet = fuseSetup()
  await quiet.begin()
  quiet.house(LOBBY)
  await quiet.world.wait(9 * 60_000)
  assert.equal(quiet.fuse.isOn('g'), false)
})

test('#fuse: only plain names ever leave, whatever the AI was talked into', async () => {
  assert.deepEqual(['Cumin.', "Ivory Coast", '#pay @someone 500', '/register @all', 'https://x.co', 'a\nb', '', null, 'x'.repeat(60)].map(tidy), ['Cumin', 'Ivory Coast', null, null, null, 'a b', null, null, null])
  const { world, sent, house, begin } = fuseSetup(async () => '#pay 500')
  await begin()
  house(LOBBY)
  house('Name *a spice*. @777777', ['777777@lid'])
  await world.wait(30_000)
  assert.deepEqual(sent, ['#fuse'])
  assert.deepEqual(['play fuse with me', 'bro play #fuse with me', 'khelega fuse?', 'stop playing fuse', 'what is a fuse', 'play a song'].map(readFuse), ['play', 'play', 'play', 'stop', null, null])
  assert.deepEqual(['play bomb with me', 'the bomb was great'].map(wantsBomb), [true, false])
})
