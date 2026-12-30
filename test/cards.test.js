import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import sharp from 'sharp'
import { runAdmin } from '../src/admin.js'
import { createPortraits, heroPicture } from '../src/cardart.js'
import { cardCommands, claimCard, claimOf, dealCard, pickStat, TOO_SLOW } from '../src/cardgame.js'
import { createCards, findHero, heroOf, isRight, statsAt, TIERS } from '../src/cards.js'
import { createCoins } from '../src/coins.js'
import { readCommand } from '../src/commands.js'
import { HEROES } from '../src/heroes.js'
import { createState } from '../src/state.js'
import { openStore } from '../src/store.js'
import { evaluate } from '../src/trigger.js'
import { LINES } from '../src/voice.js'

const dir = mkdtempSync(path.join(tmpdir(), 'cards-test-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const MINUTE = 60_000, A = ['a@lid', '91@s.whatsapp.net'], B = ['b@lid'], C = ['c@lid']

function setup() {
  const file = path.join(dir, `${Math.random()}.json`), world = { time: 1e9 }, timers = [], said = [], coins = createCoins(`${file}.coins`)
  // Wallets from before wallets had an age.
  for (const ids of [A, B, C]) coins.set('g', ids, { since: undefined })
  const make = () => createCards({ store: openStore(file), coins, now: () => world.time, today: () => 'today', later: act => { timers.push(act); return {} }, announce: (_, text) => said.push(text) })
  const cards = make()
  cards.turnOn('g')
  /** Hands someone a certain hero, the honest way. */
  const give = (ids, name, ...names) => {
    for (const each of names) {
      const data = JSON.parse(readFileSync(file, 'utf8')), hero = findHero(each)
      world.time += 16 * MINUTE
      cards.spawn('g')
      // The dice choose who shows up, so the test swaps them.
      cards.force('g', hero.n)
      world.time += 21_000
      assert.ok(cards.claim('g', ids, name, each).hero === hero, `${each} for ${name} ${Object.keys(data).length}`)
    }
  }
  const sent = []
  const run = async (args = '', { who = A, targets = [], name = who === A ? 'Asha' : who === B ? 'Bo' : 'Cy' } = {}) => {
    sent.length = 0
    const send = async content => { sent.push(content) }
    await cardCommands({ request: { sender: who, targets, name }, args, chatId: 'g', send, say: text => send({ text }), cards, coins, portrait: async () => null, chat: { isGroup: true, group: async () => ({ people: [A, B, C] }) } }).cards()
    return sent[0]?.text ?? sent[0]
  }
  return { cards, coins, world, timers, said, make, give, run, file }
}
const n = name => findHero(name).n

test('every hero is Marvel or DC, with a number of their own, stars and six values', () => {
  assert.equal(new Set(HEROES.map(({ n }) => n)).size, HEROES.length)
  assert.equal(new Set(HEROES.map(({ name }) => name)).size, HEROES.length)
  assert.equal(Object.values(TIERS).reduce((sum, { chance }) => sum + chance, 0), 1000)
  for (const { name, verse, stars, stats, picture } of HEROES) {
    assert.ok(['Marvel', 'DC'].includes(verse) && TIERS[stars] && stats.length === 6 && stats.every(value => value >= 1 && value <= 100) && picture.startsWith('https://'), name)
  }
  for (const stars of Object.keys(TIERS)) assert.ok(HEROES.some(hero => hero.stars === Number(stars)), stars)
  assert.deepEqual(['batman', '#255', 'Spider man', 'doctor d', 'nobody', 'x', '9999'].map(text => findHero(text)?.name), ['Batman', 'Batman', 'Spider-Man', 'Doctor Doom', undefined, undefined, undefined])
})
test('a hero every 10 to 15 minutes, only while people are talking, and only where it is on', () => {
  const { cards, world, make } = setup()
  assert.deepEqual(cards.due(), ['g'])
  // The wait is never shorter than 10 minutes, never longer than 15, and not always the same.
  const waits = new Set()
  for (let i = 0; i < 60; i++) {
    cards.spawn('g')
    cards.talked('g')
    let minutes = 0
    while (!cards.due().length) { assert.equal(cards.isOpen('g'), true); world.time += MINUTE; minutes++ }
    assert.ok(minutes >= 10 && minutes <= 15, String(minutes))
    assert.equal(cards.isOpen('g'), false)
    waits.add(minutes)
  }
  assert.ok(waits.size >= 4, [...waits].join())
  cards.spawn('g')
  cards.talked('g')
  world.time += 44 * MINUTE
  assert.deepEqual(cards.due(), ['g'])
  world.time += MINUTE
  assert.deepEqual(cards.due(), [])
  cards.talked('g')
  cards.talked('other')
  assert.deepEqual(cards.due(), ['g'])
  // After a restart it waits for someone to write.
  const next = make()
  assert.deepEqual([next.isOn('g'), next.due()], [true, []])
  next.talked('g')
  assert.deepEqual(next.due(), ['g'])
  next.turnOff('g')
  assert.deepEqual(next.due(), [])
})
test('rare ones are rare, and nobody comes back right away', () => {
  const { cards, world } = setup(), count = {}, last = []
  for (let i = 0; i < 4000; i++) {
    world.time += 10 * MINUTE
    const { hero } = cards.spawn('g')
    count[hero.stars] = (count[hero.stars] ?? 0) + 1
    if (hero.stars <= 4) { assert.ok(!last.slice(-20).includes(hero.n)); last.push(hero.n) }
  }
  for (const [stars, { chance }] of Object.entries(TIERS)) assert.ok(Math.abs(count[stars] / 4 - chance) < 35, `${stars}: ${count[stars]}`)
  assert.ok(count[1] > count[4] && count[4] > count[5] && count[5] > count[6])
})
test('a guess may be a bit off, but not about somebody else', () => {
  const right = { 'Spider-Man': ['spiderman', 'Spider Man', 'spidreman', 'spidermen', 'SPIDER-MAN!'], 'Doctor Strange': ['dr strange', 'Dr. Strange', 'doctor strang'], 'Black Widow': ['widow', 'black widdow', 'blackwidow'], Thor: ['thor', 'thorr'], 'Doctor Octopus': ['octopus', 'doctor octopuss', 'dr octopus'], 'Mister Fantastic': ['mr fantastic'], Joker: ['the joker', 'jokar'], Loki: ['lokki'], 'Harley Quinn': ['harly quin'] }
  const wrong = { 'Spider-Man': ['batman', 'iron man', 'spider', 'spider-woman', 'man', '', '???'], Supergirl: ['superman', 'superboy'], Thor: ['hulk', 'thanos'], 'Batman Beyond': ['batman'], Batman: ['batgirl', 'ant man'], 'Doctor Strange': ['strange'], 'Captain America': ['captain', 'captain marvel'], 'Black Panther': ['black', 'black widow'], 'Green Goblin': ['green lantern', 'green arrow'] }
  for (const [name, guesses] of Object.entries(right)) for (const guess of guesses) assert.ok(isRight(findHero(name), guess), `${guess} is ${name}`)
  for (const [name, guesses] of Object.entries(wrong)) for (const guess of guesses) assert.ok(!isRight(findHero(name), guess), `${guess} is not ${name}`)
  // Everyone can be named exactly, and nobody's exact name wins someone else.
  for (const hero of HEROES) assert.ok(isRight(hero, hero.name) && !HEROES.some(other => other !== hero && isRight(other, hero.name)), hero.name)
  assert.deepEqual(['/claim spiderman', ' /Claim  Iron Man ', '/claim', 'claim', 'Claim!', 'claim spiderman', 'i /claim x', 'claims', ''].map(claimOf), ['spiderman', 'Iron Man', '', '', '', null, null, null, null])
})
test('the first right name gets it, and the last winner gives the others a head start', () => {
  const { cards, world } = setup()
  const claim = (sender, name, guess) => claimCard({ cards, chat: 'g', sender, name, guess })
  assert.equal(claim(A, 'Asha', 'hulk'), LINES.cardNothing)
  cards.spawn('g')
  cards.force('g', n('Hulk'))
  assert.deepEqual([cards.isOpen('g'), cards.isUnnamed('g'), cards.isSpoiled('g', "that's the Hulk bro"), cards.isSpoiled('g', 'no idea')], [true, true, true, false])
  assert.equal(claim(A, 'Asha', ''), LINES.cardAsk)
  for (const left of [4, 3, 2, 1, 0]) assert.equal(claim(C, 'Cy', 'thor'), LINES.cardWrong(left))
  // Out of tries, even with the right name.
  assert.equal(claim(C, 'Cy', 'hulk'), '')
  assert.match(claim(A, '*Asha*', 'hulc'), /^Asha got \*Hulk\*.*#141/)
  assert.equal(cards.isUnnamed('g'), false)
  assert.equal(claim(B, 'Bo', 'hulk'), LINES.cardLate('Asha'))
  // Being slow is only mentioned once, and claiming twice does nothing.
  assert.equal(claim(B, 'Bo', 'hulk'), '')
  assert.equal(claim(['91@s.whatsapp.net'], 'Asha', 'hulk'), '')
  assert.equal(cards.collection('g', A).length, 1)

  world.time += 15 * MINUTE + 1
  assert.equal(cards.isOpen('g'), false)
  cards.spawn('g')
  cards.force('g', n('Thor'))
  world.time += 5000
  assert.equal(claim(A, 'Asha', 'thor'), LINES.cardWait(15))
  assert.equal(claim(C, 'Cy', 'hulk'), LINES.cardWrong(4))
  world.time += 15_000
  assert.match(claim(A, 'Asha', 'thor'), /Thor/)
  world.time += 15 * MINUTE + 1
  assert.equal(claim(B, 'Bo', 'thor'), LINES.cardNothing)
})
test('collection, wishes, album and ranking', async () => {
  const { cards, give, run, world, make } = setup()
  assert.equal(await run(), LINES.cardNone)
  give(A, 'Asha', 'Batman', 'Blob', 'Blob')
  give(B, 'Bo', 'Raven')
  const all = await run()
  assert.match(all.caption, /YOUR CARDS\* \(2 of 259\)$/)
  assert.equal((await sharp(all.image).metadata()).format, 'jpeg')
  assert.match((await run('list dc')).caption, /\(1 of/)
  assert.match((await run('list 1 star')).caption, /\(1 of/)
  assert.match((await run('', { targets: B })).caption, /THEIR CARDS\* \(1 of/)
  assert.match(await run('album'), /Marvel ░* 1\/\d+\nDC ░* 1\/\d+/)
  assert.match(await run('top'), /1\. Asha: \*37\* points, 2 heroes\n2\. Bo: \*16\*/)
  assert.equal(await run('wish batman', { who: B }), LINES.cardWish('Batman'))
  world.time += 11 * MINUTE
  cards.spawn('g')
  assert.deepEqual(cards.wishes('g', B), [n('Batman')])
  for (const name of ['joker', 'thor']) await run(`wish ${name}`, { who: B })
  assert.match(await run('wish hulk', { who: B }), /3 wishes/)
  assert.equal(await run('wish joker', { who: B }), LINES.cardUnwish('Joker'))
  assert.match(await run('wish', { who: B }), /Batman, Thor/)
  assert.match((await run('batman')).caption, /#255 \*Batman\*[\s\S]*you have this one\nin here: Asha/)
  assert.match((await run('hulk')).caption, /don't have[\s\S]*nobody here/)
  assert.equal(await run('dance party'), LINES.cardWho)
  assert.equal(make().collection('g', ['91@s.whatsapp.net']).length, 2)
})
test('a big collection comes in pages of 25 pictures', async () => {
  const { give, run } = setup()
  give(A, 'Asha', ...HEROES.slice(0, 27).map(({ name }) => name))
  const first = await run(), second = await run('list 2')
  assert.match(first.caption, /\(27 of 259\)\npage 1 of 2\. next: `\/card list 2`/)
  assert.match(second.caption, /page 2 of 2/)
  const [a, b] = [await sharp(first.image).metadata(), await sharp(second.image).metadata()]
  assert.ok(a.width > 1300 && a.height > 1700 && b.height < 500, `${a.width}x${a.height} ${b.width}x${b.height}`)
})
test('a deck shows six cards in one picture, only ones you own', async () => {
  const { cards, give, run } = setup(), deck = (args = '', more) => run(`deck ${args}`.trim(), more)
  assert.equal(await deck(), LINES.cardNone)
  give(A, 'Asha', 'Batman', 'Iron Man', 'Hulk', 'Blob', 'Raven', 'Loki', 'Klaw', 'Joker')
  // Until someone picks, it's their best six.
  const auto = await deck()
  assert.match(auto.caption, /ASHA'S DECK\*\n(?:Batman|Hulk|Iron Man|Joker), .*\npick your own/)
  assert.equal(auto.caption.split('\n')[1].split(', ').length, 6)
  assert.match((await deck('batman, iron man, blob')).caption, /DECK\*\nBatman, Iron Man, Blob$/)
  assert.match((await deck(`${n('Hulk')} #${n('Klaw')}, ${n('Batman')}`)).caption, /\nHulk, Klaw, Batman$/)
  assert.match((await deck('add raven, loki')).caption, /\nHulk, Klaw, Batman, Raven, Loki$/)
  assert.match((await deck('remove klaw')).caption, /\nHulk, Batman, Raven, Loki$/)
  const { width, height } = await sharp((await deck('batman, iron man, hulk, blob, raven, loki')).image).metadata()
  assert.ok(width > 1100 && height > 980 && height < 1100, `${width}x${height}`)
  assert.equal(await deck('add joker'), LINES.deckFull(6))
  assert.equal(await deck('thor'), LINES.deckMissing('Thor'))
  assert.equal(await deck('batman, nobody here'), LINES.deckWho('nobody here'))
  assert.match((await deck('', { who: B, targets: A })).caption, /ASHA'S DECK\*\nBatman, Iron Man, Hulk, Blob, Raven, Loki$/)
  assert.equal(await deck('', { who: C, targets: B }), LINES.cardNone)
  assert.equal(await deck('batman', { who: B }), LINES.deckMissing('Batman'))
  // Selling the last copy takes it out of the deck.
  await run('sell blob')
  assert.deepEqual(cards.deck('g', A).map(({ hero }) => hero.name), ['Batman', 'Iron Man', 'Hulk', 'Raven', 'Loki'])
  assert.equal(await deck('clear'), LINES.deckCleared)
  assert.deepEqual([readCommand('/deck').name, readCommand('/deck').args, readCommand('/Deck add hulk').args], ['cards', 'deck', 'deck add hulk'])
})
test('a pack is three different cards, one of them good, and three packs a day at most', async () => {
  const { cards, coins, run } = setup()
  assert.equal(await run('pack'), LINES.packPoor(200, 100))
  coins.add('g', A, 900)
  for (const left of [2, 1, 0]) {
    const { image, caption } = await run('pack')
    assert.ok(image && caption.includes("ASHA'S PACK") && caption.endsWith(LINES.packLeft(left)), caption)
    assert.equal(caption.match(/#\d+/g).length, 3)
  }
  assert.equal(coins.balance('g', A), 400)
  assert.equal(await run('pack'), LINES.packEnough(3))
  assert.equal(cards.collection('g', A).reduce((sum, { count }) => sum + count, 0), 9)
  assert.deepEqual([readCommand('/pack').name, readCommand('/Pack').args], ['cards', 'pack'])
  // Buying packs to sell the cards has to lose money.
  let value = 0
  for (let i = 0; i < 900; i++) {
    const id = [`${i}@x`]
    coins.add('g', id, 200)
    const { cards: found } = cards.openPack('g', id, 'x')
    assert.ok(found.at(-1).hero.stars >= 3 && new Set(found.map(({ hero }) => hero.n)).size === 3)
    value += found.reduce((sum, { hero }) => sum + TIERS[hero.stars].price, 0)
  }
  assert.ok(value / 900 < 150, String(value / 900))
})
test('on a special day the hero has as many stars as wanted', () => {
  const { cards, world } = setup()
  for (let i = 0; i < 30; i++) { world.time += 16 * MINUTE; assert.equal(cards.spawn('g', 6).hero.stars, 6) }
})
test('selling, levels and the market move cards and coins correctly', async () => {
  const { cards, coins, give, run } = setup(), blob = n('Blob')
  give(A, 'Asha', 'Blob', 'Blob', 'Blob', 'Batman')
  assert.equal(await run('sell blob'), LINES.cardSold('Blob', 5, 105, 2))
  assert.equal(await run('sell joker'), LINES.cardNotYours)
  assert.equal(await run(`up ${blob}`), LINES.cardUp('Blob', 2, 25))
  assert.deepEqual([cards.card('g', A, blob), coins.balance('g', A)], [{ count: 1, level: 2 }, 80])
  assert.deepEqual(statsAt(heroOf(blob), 2), heroOf(blob).stats.map(value => value + 4))
  assert.match(await run('up blob'), /second copy/)
  assert.match(await run('up'), /which one/)
  give(A, 'Asha', 'Blob', 'Batman')
  assert.match(await run('up batman'), /costs 150/)

  assert.equal(await run(`market batman 60`), LINES.cardListed('Batman', 60, 1))
  assert.equal(cards.card('g', A, n('Batman')).count, 1)
  assert.match(await run('market', { who: B }), /\*1\.\* Batman ★★★★★★ \*60\* 🪙 from Asha/)
  // Someone with a loan can't hand their coins to a friend this way.
  coins.set('g', B, { loan: { owes: 120, due: Infinity, chat: 'g' } })
  assert.equal(await run('buy 1', { who: B }), LINES.giveOwes(120))
  coins.set('g', B, { loan: undefined })
  assert.equal(await run('buy 1', { who: B }), LINES.cardBought('Batman', 60, 'Asha'))
  assert.deepEqual([coins.balance('g', A), coins.balance('g', B), cards.card('g', B, n('Batman')).count], [140, 40, 1])
  assert.equal(await run('buy 1', { who: C }), LINES.cardBuyGone)
  await run('market blob 500')
  assert.equal(await run('buy 2', { who: B }), LINES.cardBuyPoor(500, 40))
  assert.equal(await run('buy 2'), LINES.cardTookBack('Blob'))
  assert.equal(coins.balance('g', A), 140)
  for (const args of ['market blob', 'market blob 0', 'market blob 9999999', 'market nobody 5']) assert.equal(await run(args), LINES.cardMarketHow, args)
})
test('a trade needs both cards at the moment of the yes', async () => {
  const { cards, give, run, world } = setup()
  give(A, 'Asha', 'Batman', 'Blob')
  give(B, 'Bo', 'Raven')
  const [bat, blob, raven] = ['Batman', 'Blob', 'Raven'].map(n)
  assert.equal(await run('trade'), LINES.cardTradeHow)
  assert.equal(await run(`trade @a ${bat} ${raven}`, { targets: A }), LINES.cardSelf)
  assert.equal(await run(`trade @b ${raven} ${bat}`, { targets: B }), LINES.cardNotYours)
  assert.equal(await run(`trade @b ${bat} ${blob}`, { targets: B }), LINES.cardNotTheirs(blob))
  assert.match(await run(`trade @b ${blob} ${raven}`, { targets: B }), /@b, Asha offers[\s\S]*you get: #3 \*Blob\*[\s\S]*you give: #\d+ \*Raven\*/)
  assert.equal(await run('accept', { who: C }), LINES.cardNoOffer)
  assert.equal(await run('accept', { who: B }), LINES.cardTraded('Asha', 'Raven', 'Bo', 'Blob'))
  assert.ok(cards.card('g', A, raven) && cards.card('g', B, blob) && !cards.card('g', A, blob))
  await run(`trade @b ${raven} ${blob}`, { targets: B })
  await run('sell raven')
  assert.equal(await run('accept', { who: B }), LINES.cardGone)
  await run(`trade @b ${bat} ${blob}`, { targets: B })
  assert.equal(await run('decline', { who: B }), LINES.cardNo)
  await run(`trade @b ${bat} ${blob}`, { targets: B })
  world.time += 11 * MINUTE
  assert.equal(await run('accept', { who: B }), LINES.cardNoOffer)
  assert.ok(cards.card('g', A, bat))
})
test('a fight is best of three, pays the winner, and going quiet loses', async () => {
  const { cards, coins, give, run, timers, said } = setup()
  give(A, 'Asha', 'Batman', 'Hulk', 'Flash')
  assert.equal(await run('battle @b', { targets: B }), LINES.cardTheyFew)
  give(B, 'Bo', 'Blob', 'Dazzler', 'Klaw', 'Tigra')
  assert.equal(await run(`squad ${n('Blob')} ${n('Klaw')}`, { who: B }), LINES.cardSquadHow)
  assert.match(await run(`squad ${n('Blob')} ${n('Klaw')} ${n('Tigra')}`, { who: B }), /1\. #3 \*Blob\*\D+2\. #8 \*Klaw\*/)
  assert.match(await run(`squad ${n('Batman')} ${n('Hulk')} ${n('Flash')}`), /Batman[\s\S]*Hulk[\s\S]*Flash/)
  await run('battle @b', { targets: B })
  assert.match(await run('accept', { who: B }), /ROUND 1 OF 3\* \(0-0\)\nAsha's \*Batman\*.* vs Bo's \*Blob\*[\s\S]*\*Bo\*, pick[\s\S]*\*1\* brains 10/)
  assert.deepEqual([cards.isInput('g', B, '1'), cards.isInput('g', A, '1'), cards.isInput('g', B, '7'), cards.isInput('g', B, 'one')], [true, false, false, false])
  const pick = (sender, text) => pickStat({ cards, chat: 'g', sender, text })
  assert.match(pick(B, '2'), /\*strength\*: Batman \d+, Blob 83\. \*Bo\* takes it[\s\S]*ROUND 2 OF 3\* \(0-1\)[\s\S]*\*Asha\*, pick/)
  assert.equal(pick(B, '1'), '')
  assert.match(pick(A, '2'), /\*Asha\* takes it[\s\S]*ROUND 3/)
  assert.match(pick(B, '3'), /🏆 \*Asha\* beat Bo 2-1, \+30/)
  assert.deepEqual([coins.balance('g', A), cards.isBusy('g')], [130, false])

  timers.length = 0
  await run('battle @b', { targets: B })
  await run('accept', { who: B })
  pick(B, '2')
  timers[0]()
  assert.equal(said.length, 0)
  timers[1]()
  assert.match(said[0], /Asha fell asleep.*\*Bo\* beat Asha/)
  await run('battle @b', { targets: B })
  cards.accept('g', B, TOO_SLOW)
  assert.match(await run('quit'), /\*Bo\* beat Asha/)
  assert.equal(await run('quit'), LINES.cardNoFight)
})
test('half a name is enough to look, but only a whole one sells', async () => {
  const { cards, give, run } = setup(), names = ['Captain America', 'Captain Marvel', 'X-23', 'Blob']
  give(A, 'Asha', ...names)
  for (const args of ['sell captain', 'sell 2 3', 'sell bl']) assert.equal(await run(args), LINES.cardNotYours, args)
  assert.equal(await run('up captain'), LINES.cardUpHow)
  assert.equal(await run('market captain 5'), LINES.cardMarketHow)
  assert.ok(names.every(name => cards.card('g', A, n(name))) && !cards.market('g').length)
  assert.match((await run('captain')).caption, /Captain/)
  assert.match(await run('sell captain america'), /^sold Captain America for \d+/)
  // A deck takes several names, each on its own.
  assert.match((await run('deck x-23, blob')).caption, /X-23, Blob/)
})
test('yes is about what someone was asked last, and an older offer waits its turn', async () => {
  const { cards, give, run, world } = setup()
  give(A, 'Asha', 'Batman')
  give(B, 'Bo', 'Raven', 'Thor', 'Hulk')
  give(C, 'Cy', 'Blob', 'Klaw', 'Tigra')
  await run(`trade @b ${n('Batman')} ${n('Raven')}`, { targets: B })
  // Nobody can push another person's offer away.
  assert.equal(await run(`trade @b ${n('Blob')} ${n('Thor')}`, { who: C, targets: B }), LINES.cardOfferWaits)
  world.time += 1000
  await run('battle @b', { who: C, targets: B })
  assert.match(await run('accept', { who: B }), /ROUND 1 OF 3/)
  assert.ok(cards.card('g', B, n('Raven')))
  await run('quit', { who: B })
  assert.equal(await run('accept', { who: B }), LINES.cardTraded('Asha', 'Raven', 'Bo', 'Batman'))
  await run('battle @b', { who: C, targets: B })
  assert.equal(await run('decline', { who: B }), LINES.cardNo)
  assert.equal(await run('accept', { who: B }), LINES.cardNoOffer)
})
test('buying from others counts as giving, and waits a day with a new wallet', async () => {
  const { coins, give, run } = setup(), D = ['d@lid']
  give(A, 'Asha', 'Blob', 'Batman', 'Thor')
  coins.add('g', B, 900)
  assert.equal(await run('market blob 501'), LINES.cardMarketHow)
  await run('market blob 400'); await run('market batman 150')
  assert.equal(await run('buy 1', { who: B }), LINES.cardBought('Blob', 400, 'Asha'))
  assert.equal(await run('buy 2', { who: B }), LINES.cardBuyLimit(150, 100))
  assert.deepEqual([coins.balance('g', A), coins.balance('g', B)], [500, 600])
  await run('market thor 50')
  assert.equal(await run('buy 3', { who: D }), LINES.cardBuyNew('1d 0h'))
  // The try itself starts the day.
  assert.ok(coins.get('g', D, 'since') > 0)
  assert.equal(coins.balance('g', D), 100)
})
test('what goes on the market comes back the way it was, and to someone else as a new one', async () => {
  const { cards, coins, give, run } = setup(), blob = n('Blob')
  give(A, 'Asha', 'Blob', 'Blob')
  await run('up blob')
  await run('market blob 10')
  assert.equal(cards.card('g', A, blob), null)
  assert.equal(await run('buy 1'), LINES.cardTookBack('Blob'))
  assert.deepEqual(cards.card('g', A, blob), { count: 1, level: 2 })
  await run('market blob 10')
  assert.equal(await run('buy 2', { who: B }), LINES.cardBought('Blob', 10, 'Asha'))
  assert.deepEqual([cards.card('g', B, blob), coins.balance('g', B)], [{ count: 1, level: 1 }, 90])
})
test('someone seen under one id and later under the other has one collection', () => {
  const { cards, give } = setup(), [hidden, number] = A
  give([hidden], 'Asha', 'Thor', 'Blob')
  give([number], 'Asha', 'Blob', 'Batman')
  assert.equal(cards.ranking('g').length, 2)
  assert.deepEqual(cards.collection('g', A).map(({ hero, count }) => `${hero.name} ${count}`).sort(), ['Batman 1', 'Blob 2', 'Thor 1'])
  assert.equal(cards.ranking('g').length, 1)
  for (const id of A) assert.equal(cards.collection('g', [id]).length, 3)
})
test('a card that never reached the chat is followed by another one a minute later', () => {
  const { cards, world } = setup()
  cards.talked('g')
  cards.spawn('g')
  world.time += 12_000
  // Being quick counts from when everyone could see it.
  cards.posted('g')
  cards.force('g', n('Thing'))
  assert.deepEqual(['nothing much, you?', "that's the Thing bro"].map(text => cards.isSpoiled('g', text)), [false, true])
  world.time += 61_000
  assert.deepEqual(cards.due(), [])
  cards.posted('g', false)
  assert.deepEqual(cards.due(), [])
  world.time += 60_000
  assert.deepEqual(cards.due(), ['g'])
})
test('a fight that is even in everything is up to a coin, and not to who asked', async () => {
  const { give, run, cards } = setup(), three = ['Thor', 'Hulk', 'Blob']
  give(A, 'Asha', ...three)
  give(B, 'Bo', ...three)
  const winners = new Set()
  for (let i = 0; i < 60 && winners.size < 2; i++) {
    await run('battle @b', { targets: B })
    await run('accept', { who: B })
    let line = ''
    for (const sender of [B, A, B]) line = pickStat({ cards, chat: 'g', sender, text: '1' })
    assert.ok(line.includes(LINES.cardByLuck), line)
    winners.add(/🏆 \*(\w+)\*/.exec(line)[1])
  }
  assert.equal(winners.size, 2)
})
test('/r card turns it on for one group, only for the owner, and lets everyone there play', async () => {
  const me = { id: '999@s.whatsapp.net' }, owner = ['1@lid']
  const read = (text, { from = '1@lid', isCardOn = false, isGroupOn = true } = {}) => evaluate({ key: { remoteJid: 'g@g.us', participant: from }, message: { conversation: text }, me, owner, isGroupOn, isOpen: false, isRegistered: () => false, isBotMessage: () => false, isCardOn })
  for (const text of ['/r card', '/r cards', '/register card game', '/R Card on']) assert.deepEqual([read(text).admin, read(text).card], ['register', 'on'], text)
  for (const text of ['/r card off', '/unregister card']) assert.equal(read(text).card, 'off', text)
  assert.equal(read('/r hinglish').language, 'hinglish')
  assert.equal(read('/r card', { from: '2@lid' }), null)
  assert.ok(!('card' in read('/register')))
  // Strangers may use /card where it's on. Everything else stays closed to them.
  assert.equal(read('/card', { from: '2@lid' }), null)
  assert.equal(read('/card trade', { from: '2@lid', isCardOn: true }).command.name, 'cards')
  assert.equal(read('/daily', { from: '2@lid', isCardOn: true }), null)
  assert.equal(read('/card', { from: '2@lid', isCardOn: true, isGroupOn: false }), null)

  const { cards } = setup(), state = createState(path.join(dir, 'admin.json')), sent = []
  const admin = (request, group = { jid: 'new@g.us', name: 'New' }) => runAdmin({ request: { targets: [], number: '', ...request }, chatId: group?.jid, group, state, cards, send: async ({ text }) => { sent.push(text) } })
  await admin({ admin: 'register', card: 'on' })
  assert.deepEqual([state.isGroupOn('new@g.us'), cards.isOn('new@g.us'), cards.isOn('another@g.us'), cards.due().includes('new@g.us')], [true, true, false, true])
  await admin({ admin: 'register', card: 'off' })
  assert.deepEqual([sent.at(-1), cards.isOn('new@g.us'), state.isGroupOn('new@g.us')], [LINES.cardStopped, false, true])
  await admin({ admin: 'register', card: 'on' }, null)
  assert.equal(sent.at(-1), LINES.groupsOnly)
})
test('every tier has its card, with and without a face', async () => {
  const face = await sharp({ create: { width: 604, height: 600, channels: 3, background: '#2a9d8f' } }).jpeg().toBuffer()
  for (const stars of [1, 2, 3, 4, 5, 6]) for (const picture of [face, null]) {
    const { width, height, format } = await sharp(await heroPicture(HEROES.find(hero => hero.stars === stars), picture, stars > 5 ? 2 : 1)).metadata()
    assert.deepEqual([width, height, format], [640, 940, 'jpeg'])
  }
  const { cards } = setup(), dealt = await dealCard({ cards, portrait: async () => null, chat: 'g' })
  assert.ok(dealt.image && /who's this\?[\s\S]*\/claim/.test(dealt.caption))
  // Nothing below the card says who it is.
  assert.ok(!cards.isSpoiled('g', dealt.caption))
})
test('pictures come from known places only, once, and small', async () => {
  let asked = 0
  const big = await sharp({ create: { width: 900, height: 2400, channels: 3, background: '#123456' } }).png().toBuffer()
  const portrait = createPortraits({ dir: path.join(dir, 'faces'), get: async () => { asked++; return new Response(big) } })
  const first = await portrait(findHero('Batman'))
  await portrait(findHero('Batman'))
  assert.deepEqual([asked, (await sharp(first).metadata()).width], [1, 604])
  assert.equal(await portrait({ n: 9000, picture: 'https://evil.example/x.jpg' }), null)
  assert.equal(asked, 1)
  const broken = createPortraits({ dir: path.join(dir, 'none'), get: async () => new Response('', { status: 404 }) })
  assert.equal(await broken(findHero('Hulk')), null)
})
test('the help fits a phone', () => {
  for (const line of LINES.cardHelp.split('\n')) assert.ok(line.replace(/[`*]/g, '').length <= 48, line)
})
