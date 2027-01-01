import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import sharp from 'sharp'
import { createCoins } from '../src/coins.js'
import { createPoke, pokeCommands } from '../src/poke.js'
import { BADGES, STARTERS, TRAINERS, WORLD } from '../src/pokeworld.js'
import { teamPicture } from '../src/pokeart.js'
import { catchChance, endTurn, expAt, freshSide, gainExp, makeMon, maxHp, statsOf, useMove } from '../src/pokebattle.js'
import { createPokedata } from '../src/pokedata.js'
import { openStore } from '../src/store.js'
import { LINES } from '../src/voice.js'

const dir = mkdtempSync(path.join(tmpdir(), 'poke-test-'))
after(() => rmSync(dir, { recursive: true, force: true }))

// A stand-in for PokéAPI with made-up creatures. Every species is "Mon<id>", and they all know Hit (1) and Glare (2).
const link = (what, id, name = `${what}${id}`) => ({ name, url: `https://x/${what}/${id}/` })
const en = name => [{ language: { name: 'fr' }, name: 'non' }, { language: { name: 'en' }, name }]
const typeOf = id => id === 4 ? 'fire' : id === 7 ? 'water' : 'grass'
const answers = {
  pokemon: id => ({
    name: `mon${id}`, base_experience: 60, stats: ['hp', 'attack', 'defense', 'special-attack', 'special-defense', 'speed'].map(name => ({ stat: { name }, base_stat: 50 })),
    types: [{ type: { name: 'fairy' } }], past_types: [{ generation: { name: 'generation-v' }, types: [{ type: { name: typeOf(id) } }] }],
    moves: [[1, 1], [2, 1], [3, 6], [4, 7], [5, 8]].map(([move, level]) => ({ move: link('move', move), version_group_details: [
      { version_group: { name: 'firered-leafgreen' }, move_learn_method: { name: 'level-up' }, level_learned_at: level }, { version_group: { name: 'sword-shield' }, move_learn_method: { name: 'level-up' }, level_learned_at: 99 }] }))
  }),
  'pokemon-species': id => ({ names: en(`Mon${id}`), capture_rate: 255, growth_rate: { name: 'medium' }, evolution_chain: link('evolution-chain', id) }),
  // 4 becomes 5 at level 7. Everything else stays what it is, or would become something newer than the game.
  'evolution-chain': id => ({ chain: { species: link('s', id), evolves_to: [{ species: link('s', id === 4 ? 5 : id === 10 ? 11 : 900), evolution_details: [id === 10 ? { trigger: { name: 'trade' } } : { trigger: { name: 'level-up' }, min_level: 7 }], evolves_to: [] }] } }),
  move: id => ({
    names: en(['', 'Hit', 'Glare', 'Bite', 'Doze', 'Fix'][id]), type: { name: 'normal' }, damage_class: { name: id === 1 || id === 3 ? 'physical' : 'status' }, power: id === 1 ? 40 : id === 3 ? 60 : null, accuracy: id === 1 ? 100 : null,
    priority: 0, target: { name: id === 5 ? 'user' : 'selected-pokemon' }, stat_changes: id === 2 ? [{ stat: { name: 'defense' }, change: -1 }] : [],
    meta: { ailment: { name: id === 4 ? 'sleep' : 'none' }, category: { name: 'x' }, healing: id === 5 ? 50 : 0, drain: 0, crit_rate: 0, ailment_chance: 0, flinch_chance: 0, stat_chance: 0, min_hits: null, max_hits: null }
  }),
  type: name => ({
    damage_relations: { double_damage_to: [{ name: 'fairy' }], half_damage_to: [], no_damage_to: [] },
    past_damage_relations: [
      { generation: { name: 'generation-v' }, damage_relations: { double_damage_to: name === 'fire' ? [{ name: 'grass' }] : [], half_damage_to: name === 'fire' ? [{ name: 'water' }] : [], no_damage_to: name === 'normal' ? [{ name: 'ghost' }] : [] } },
      { generation: { name: 'generation-i' }, damage_relations: { double_damage_to: [{ name: 'grass' }], half_damage_to: [], no_damage_to: [] } }]
  }),
  location: id => ({ names: en(`Place ${id}`) }),
  'location-area': () => ({ pokemon_encounters: [{ pokemon: link('pokemon', 16), version_details: [
    { version: { name: 'firered' }, encounter_details: [{ method: { name: 'walk' }, chance: 50, min_level: 2, max_level: 2 }, { method: { name: 'surf' }, chance: 50, min_level: 40, max_level: 40 }] }, { version: { name: 'gold' }, encounter_details: [{ method: { name: 'walk' }, chance: 9, min_level: 90, max_level: 90 }] }] }] })
}
let requests = 0, online = true
const get = async url => {
  requests++
  if (!online) throw new Error('offline')
  if (url.includes('githubusercontent')) return new Response('', { status: 404 })
  const [, what, id] = url.match(/v2\/([\w-]+)\/([\w-]+)/)
  return Response.json(answers[what](Number(id) || id))
}
const freshData = () => createPokedata({ dir: mkdtempSync(path.join(dir, 'data-')), get, retryAfter: 1 })
/** A dice that says what it's told, and 0 after that. */
const dice = (...rolls) => () => rolls.shift() ?? 0

function setup({ random = () => 0 } = {}) {
  const data = freshData(), file = path.join(dir, `${Math.random()}.json`), timers = [], said = []
  const world = { time: 1000 }, coins = createCoins(`${file}.coins`)
  const make = () => createPoke({ data, store: openStore(file), coins, random, now: () => world.time, later: act => { timers.push(act); return {} }, announce: (_, text) => said.push(text), today: () => 'today' })
  const poke = make()
  return { data, poke, make, coins, world, timers, said, file, save: person => JSON.parse(readFileSync(file, 'utf8')).dm[person] }
}
const A = ['91@s.whatsapp.net', 'a@lid'], B = ['b@lid']
/** The number in front of an option. */
const number = ({ text }, label) => text.match(new RegExp(`\\*(\\d)\\* ${label}`))?.[1]

test('facts are asked for once, in the old generation\'s version, and survive a restart', async () => {
  const folder = mkdtempSync(path.join(dir, 'facts-')), data = createPokedata({ dir: folder, get })
  await Promise.all([data.need('species', [4, 4]), data.need('species', [4])])
  const { name, types, evolves, learns, stats } = data.species(4)
  assert.deepEqual([name, types, evolves, learns[0], stats.spa], ['Mon4', ['fire'], { to: 5, level: 7 }, [1, 1], 50])
  assert.equal(data.has('species', 5), false)
  assert.deepEqual([data.effect('fire', ['grass']), data.effect('fire', ['water']), data.effect('normal', ['ghost'])], [2, 0.5, 0])
  await data.need('places', ['88/295', '86'])
  assert.deepEqual(data.place('88/295'), { name: 'Place 88', wild: [{ id: 16, chance: 50, min: 2, max: 2 }] })
  assert.deepEqual(data.place('86').wild, [])
  const before = requests
  await createPokedata({ dir: folder, get }).need('species', [4])
  assert.equal(requests, before)
  assert.equal((await Promise.all([1, 2, 3, 6, 8, 9, 11, 12].map(id => data.need('species', [id])))).length, 8)
})
test('an error dressed up as a good answer is asked for again', async () => {
  let hiccups = 2
  const flaky = async url => url.includes('/move/3') && hiccups-- > 0 ? Response.json({ status: 'error', message: 'x' }) : get(url)
  const data = createPokedata({ dir: mkdtempSync(path.join(dir, 'flaky-')), get: flaky, retryAfter: 1 })
  await data.need('species', [4])
  assert.equal(data.move(3).name, 'Bite')
  // When it stays broken, the rest is still kept.
  const folder = mkdtempSync(path.join(dir, 'broken-')), broken = createPokedata({ dir: folder, get: async url => url.includes('/move/3') ? Response.json({ status: 'error', message: 'x' }) : get(url), retryAfter: 1 })
  await assert.rejects(broken.need('species', [4]), /hiccup/)
  assert.equal(createPokedata({ dir: folder, get }).move(1).name, 'Hit')
})
const freshBox = freshData()
await freshBox.need('species', [7])
test('the math of the old games', async () => {
  const data = freshData()
  await data.need('species', [4, 7, 1])
  const mon = makeMon(data, 4, 10, () => 0)
  assert.deepEqual([maxHp(data, mon), statsOf(data, mon).atk, mon.moves, mon.exp], [30, 15, [2, 3, 4, 5], 1000])
  assert.deepEqual([expAt('fast', 10), expAt('slow', 10), expAt('medium-slow', 1), expAt('medium-slow', 10)], [800, 1250, 0, 560])
  assert.deepEqual(gainExp(data, mon, 331 + 397), [11, 12])
  assert.equal(mon.hp, maxHp(data, mon))
  // Weaker is easier, and it never goes above certain.
  assert.equal(Math.round(catchChance(data, { ...mon, hp: maxHp(data, mon) })), 33)
  assert.equal(catchChance(data, { ...mon, hp: 1, status: 'sleep' }), 100)

  const side = (id, over) => ({ mon: { ...makeMon(data, id, 10, () => 0), ...over }, ...freshSide(), label: `Mon${id}` })
  const me = side(4), foe = side(7), log = []
  useMove(data, me, foe, data.move(1), dice(0, 0, 5, 15), log)
  assert.deepEqual(log, ['Mon4 used *Hit*, -6'])
  assert.equal(foe.mon.hp, 24)
  useMove(data, me, foe, data.move(2), () => 0, log)
  assert.deepEqual([foe.stages.def, log.at(-1)], [-1, "Mon4 used *Glare*. Mon7's defense fell"])
  // A sleeping one loses turns, then wakes up. A second problem doesn't replace the first.
  useMove(data, me, foe, data.move(4), () => 0, log)
  assert.equal(foe.mon.status, 'sleep')
  useMove(data, me, foe, data.move(4), () => 0, log)
  assert.match(log.at(-1), /nothing happened/)
  useMove(data, foe, me, data.move(1), () => 1, log)
  assert.match(log.at(-1), /fast asleep/)
  useMove(data, foe, me, data.move(1), () => 1, log)
  assert.match(log.at(-2), /woke up/)
  me.mon.hp = 10
  useMove(data, me, foe, data.move(5), () => 0, log)
  assert.deepEqual([me.mon.hp, foe.mon.hp > 0], [25, true])
  me.mon.status = 'poison'
  endTurn(data, me, foe, log)
  assert.equal(me.mon.hp, 22)
})
test('a journey: starter, rival, catching, learning, evolving, and a restart in the middle', async () => {
  const { poke, make, save, coins } = setup()
  let view = await poke.open('g', A, '*Asha*')
  assert.match(view.text, /🎮 \*Asha\*[\s\S]*\*1\* Mon1   \*2\* Mon4\n?\s*\*3\* Mon7/)
  view = await poke.play('g', A, '2')
  // The rival takes what beats it.
  assert.match(view.text, /sent out \*Mon7\*[\s\S]*Mon7 lv 5[\s\S]*Mon4 lv 5 .*\(you\)[\s\S]*\*1\* Hit   \*2\* Glare/)
  assert.ok(!number(view, 'ball') && !number(view, 'run'))
  const again = make()
  const before = view.text.split('\n').slice(-4)
  assert.deepEqual((await again.open('g', A, 'Asha')).text.split('\n').slice(-4), before)

  let steps = 0
  while (save('a@lid').battle && steps++ < 40) view = await poke.play('g', A, '1')
  assert.equal(save('a@lid').money > 0 && !save('a@lid').battle, true)
  while (!save('a@lid').beaten.includes('rival2') && steps++ < 400) {
    const p = save('a@lid'), low = p.party[0]?.hp < 12
    const wants = p.battle ? (number(view, 'ball') && p.caught.length < 2 ? 'ball' : number(view, 'Bite') ? 'Bite' : 'Hit')
      : p.pending.length ? 'Glare' : low && number(view, 'heal') ? 'heal' : p.place === 'home' ? 'go to' : p.place === 'road1' ? (low ? 'go to Place 86' : p.party[0].level < 11 ? 'search' : 'go to Place 154') : p.place === 'town1' ? 'go to Place 102' : 'fight'
    view = await poke.play('g', A, number(view, wants) ?? '1')
    assert.doesNotMatch(view.text, /undefined|NaN|object/)
  }
  const p = save('a@lid')
  assert.ok(p.beaten.includes('rival2'), `still going after ${steps}`)
  assert.equal(p.party[0].id, 5)
  assert.ok(p.caught.includes(16) && p.party.length === 2 || p.caught.includes(16))
  assert.ok(p.party.every(({ moves }) => moves.length <= 4))
  assert.deepEqual(poke.ranking().map(({ name, badges }) => [name, badges]), [['Asha', 0]])
  assert.equal(coins.balance('g', A), 1000)
})
test('a team is a picture, and a number there decides who goes first', async () => {
  const { poke, save, file, make } = setup()
  await poke.open('g', A, 'Asha')
  await poke.play('g', A, '1')
  const all = JSON.parse(readFileSync(file, 'utf8')), p = all.dm['a@lid']
  Object.assign(p, { battle: null, mode: 'place', party: [p.party[0], { ...p.party[0], uid: 9, id: 7, hp: 3 }] })
  writeFileSync(file, JSON.stringify(all))
  const next = make()
  let view = await next.open('g', A, 'Asha', 'team')
  const { format, width } = await sharp(view.image).metadata()
  assert.deepEqual([format, width], ['jpeg', 648])
  view = await next.play('g', A, '2')
  assert.equal(view.image, undefined)
  assert.equal(save('a@lid').party[0].id, 7)
  for (const count of [1, 4, 6]) assert.ok(await teamPicture(Array.from({ length: count }, (_, i) => ({ name: 'Mon', level: 5, hp: i, most: 10, type: 'fire', sprite: null }))))
})
test('numbers only count for someone with a screen open, and only when they are on it', async () => {
  const { poke, world } = setup()
  const isInput = (...message) => Boolean(poke.isInput(...message))
  assert.equal(isInput('g', A, '1'), false)
  await poke.open('g', A, 'Asha')
  assert.deepEqual(['1', ' 3 ', '4', '0', '12', '1 more', 'k', ''].map(text => isInput('g', A, text)), [true, true, false, false, false, false, false, false])
  // WhatsApp sometimes shows only one of a person's two ids.
  assert.deepEqual([isInput('g', ['a@lid'], '1'), isInput('g', ['91@s.whatsapp.net'], '1'), isInput('g', B, '1'), isInput('other@g.us', A, '1')], [true, true, false, false])
  world.time += 5 * 60_000
  assert.equal(isInput('g', A, '1'), false)
  await poke.open('g', A, 'Asha')
  poke.close('g', A)
  assert.equal(isInput('g', A, '1'), false)
  assert.equal(await poke.play('g', A, '9'), null)
})
test('friends fight with copies at one level, one at a time, and walking away loses', async () => {
  const { poke, coins, world, timers, said, save } = setup()
  for (const [who, choice] of [[A, '2'], [B, '1']]) { await poke.open('g', who, who === A ? 'Asha' : 'Bo'); await poke.play('g', who, choice) }
  const before = JSON.stringify([save('a@lid').party, save('b@lid').party])
  assert.equal(await poke.accept('g', B, 'Bo'), null)
  poke.invite('g', A, B, 'Asha')
  world.time += 3 * 60_000 + 1
  assert.equal(await poke.accept('g', B, 'Bo'), null)
  poke.invite('g', A, B, 'Asha')
  assert.equal(await poke.accept('g', ['c@lid'], 'Cy'), null)
  let view = await poke.accept('g', B, 'Bo')
  assert.match(view.text, /BATTLE[\s\S]*Asha: Mon4 lv 20[\s\S]*Bo: Mon1 lv 20[\s\S]*\*Asha\*, your move/)
  assert.deepEqual([poke.isBusy('g'), Boolean(poke.isInput('g', A, '1')), poke.isInput('g', B, '1')], [true, true, null])
  let turns = 0
  while (poke.isBusy('g') && turns++ < 60) view = await poke.play('g', turns % 2 ? A : B, '1')
  assert.match(view.text, /🏆 \*Asha\* beat Bo, \+900 🪙/)
  assert.deepEqual([coins.balance('g', A), coins.balance('g', B)], [1900, 1000])
  // The real teams are untouched.
  assert.equal(JSON.stringify([save('a@lid').party, save('b@lid').party]), before)

  // Going quiet loses, but only the timer of the current move counts.
  timers.length = 0
  poke.invite('g', A, B, 'Asha')
  await poke.accept('g', B, 'Bo')
  await poke.play('g', A, '1')
  timers[0]()
  assert.equal(said.length, 0)
  timers[1]()
  assert.match(said[0], /Bo took too long.*Asha\* beat Bo/)
  poke.invite('g', A, B, 'Asha')
  await poke.accept('g', B, 'Bo')
  assert.match(poke.giveUp('g', A), /Bo\* beat Asha/)
  assert.equal(poke.giveUp('g', A), '')
})
test('without internet it fails without losing anything', async () => {
  const { poke, save } = setup()
  await poke.open('g', A, 'Asha')
  await poke.play('g', A, '1')
  const { poke: other } = setup()
  online = false
  try {
    await assert.rejects(other.open('g', A, 'Asha'))
    // What's here already keeps working.
    assert.match((await poke.play('g', A, '1')).text, /Hit/)
  } finally { online = true }
  assert.ok(save('a@lid').party.length)
  assert.match((await other.open('g', A, 'Asha')).text, /who do you pick/)
})
test('the world fits together', () => {
  for (const [key, { to, trainers = [], gym, needs }] of Object.entries(WORLD)) {
    for (const next of to) assert.ok(WORLD[next].to.includes(key), `${next} leads back to ${key}`)
    for (const name of [...trainers, ...(gym ? [gym] : []), ...(needs ? [needs] : [])]) assert.ok(TRAINERS[name], name)
  }
  assert.equal(STARTERS.length, 3)
  for (const line of LINES.pokeHelp.split('\n')) assert.ok(line.length <= 48, line)
})

/** Two players with teams of [species, level], and one with none. */
async function withTeams(teams, over = {}) {
  const all = setup()
  const saves = { g: {} }
  await all.data.need('species', Object.values(teams).flat().map(([id]) => id))
  for (const [person, team] of Object.entries(teams)) {
    saves.g[person] = {
      chat: 'g', ids: [person], name: person[0].toUpperCase(), place: 'town2', home: 'town2', money: 0, items: { ball: 0, potion: 0 }, box: [], caught: [], beaten: [], pending: [], battle: null, mode: 'place', runs: 0, starter: 1,
      party: team.map(([id, level], index) => ({ ...makeMon(all.data, id, level, () => 0), uid: `${person}${index}` })), ...over[person]
    }
  }
  writeFileSync(all.file, JSON.stringify(saves))
  return { ...all, poke: all.make() }
}
test('a trade needs both picks and both yeses, and can make one evolve', async () => {
  const { poke, save, timers, said } = await withTeams({ 'a@lid': [[10, 12], [16, 40]], 'b@lid': [[7, 9]] })
  const start = async () => { poke.invite('g', A, B, 'Asha', 'trade'); return poke.accept('g', B, 'Bo') }
  let view = await start()
  assert.match(view.text, /🔁 \*TRADE\*\nAsha gives: \.\.\.\nBo gives: \.\.\.\n\n\*Asha\*, who[\s\S]*\*1\* Mon10 lv 12\n\*2\* Mon16 lv 40\n\*3\* cancel/)
  assert.deepEqual([Boolean(poke.isInput('g', A, '1')), poke.isInput('g', B, '1')], [true, null])
  // Too strong for someone without badges, so it's still the same person's turn.
  view = await poke.play('g', A, '2')
  assert.match(view.text, /Bo can only handle up to lv 20[\s\S]*\*Asha\*, who/)
  await poke.play('g', A, '1')
  view = await poke.play('g', B, '1')
  assert.match(view.text, /Asha gives: \*Mon10\* lv 12\nBo gives: \*Mon7\* lv 9\n\n\*Asha\*, deal/)
  view = await poke.play('g', A, '1')
  assert.match(view.text, /\*Bo\*, deal/)
  assert.equal(save('a@lid').party[0].id, 10)
  view = await poke.play('g', B, '1')
  assert.match(view.text, /Asha got \*Mon7\* lv 9\nBo got \*Mon10\* lv 12\n✨ \*and it evolved into Mon11!\*/)
  assert.deepEqual([save('a@lid').party.map(({ id }) => id), save('b@lid').party.map(({ id }) => id), save('b@lid').caught, poke.isBusy('g')], [[7, 16], [11], [11], false])

  // Saying no, giving up or going quiet changes nothing.
  const before = JSON.stringify([save('a@lid').party, save('b@lid').party])
  await start()
  assert.match((await poke.play('g', A, '3')).text, /trade is off/)
  await start()
  assert.match(poke.giveUp('g', B), /trade is off/)
  timers.length = 0
  await start()
  await poke.play('g', A, '1')
  timers[0]()
  assert.equal(said.length, 0)
  timers[1]()
  assert.match(said[0], /Bo took too long.*trade is off/)
  assert.deepEqual([poke.isBusy('g'), JSON.stringify([save('a@lid').party, save('b@lid').party])], [false, before])
})
test('nobody trades away one that is in a fight', async () => {
  const { poke, save } = await withTeams({ 'a@lid': [[10, 12]], 'b@lid': [[7, 9]] }, { 'b@lid': { pending: [{ uid: 'b@lid0', move: 3 }] } })
  poke.invite('g', A, B, 'Asha', 'trade')
  assert.equal((await poke.accept('g', B, 'Bo')).text, LINES.pokeTied('Bo'))
  assert.deepEqual([poke.isBusy('g'), save('a@lid').party[0].id], [false, 10])
})
test('the commands say who is missing and tag who is asked', async () => {
  const { poke } = await withTeams({ 'a@lid': [[10, 12]], 'b@lid': [[7, 9]] }), sent = [], shown = []
  const run = async (args, targets = [], sender = A) => {
    sent.length = shown.length = 0
    const send = async content => { sent.push(content) }
    await pokeCommands({ request: { sender, targets, name: 'Asha' }, args, chatId: 'g', send, say: text => send({ text }), poke, chat: { isGroup: true, show: async view => { shown.push(view.text) }, group: async () => ({ people: [A, B, ['c@lid']] }) } }).poke()
    return sent[0]
  }
  for (const kind of ['trade', 'battle']) {
    assert.equal((await run(kind)).text, LINES.pokeWithHow(kind))
    assert.equal((await run(`${kind} @a`, ['a@lid'])).text, LINES.pokeSelf(kind))
    assert.equal((await run(`${kind} @c`, ['c@lid'])).text, LINES.pokeTheyNoTeam)
    assert.deepEqual(await run(`${kind} @b`, ['b@lid']), { text: LINES.pokeInvite('@b', 'Asha', kind), mentions: ['b@lid'] })
  }
  assert.equal((await run('accept')).text, LINES.pokeNoInvite)
  await run('trade @b', ['b@lid'])
  await run('accept', [], B)
  assert.match(shown[0], /TRADE/)
  assert.equal((await run('battle @b', ['b@lid'])).text, LINES.pokeBusy)
  assert.equal((await run('quit')).text, LINES.pokeTradeOff)
})
test('every place works at every stage, with never more than nine choices', async () => {
  for (const done of [0, 3, 7, 8]) for (const place of Object.keys(WORLD)) {
    const { poke } = await withTeams({ 'a@lid': [[4, 30], [7, 5]] }, { 'a@lid': { place, box: [{ ...makeMon(freshBox, 7, 5, () => 0) }], beaten: Object.values(WORLD).filter(({ gym }) => BADGES.slice(0, done).includes(gym)).flatMap(({ trainers }) => trainers), visited: Object.keys(WORLD).filter(key => WORLD[key].town) } })
    const { text } = await poke.open('g', A, 'Asha')
    const numbers = [...text.matchAll(/\*(\d+)\* /g)].map(([, value]) => Number(value))
    assert.ok(numbers.length <= 9 && numbers.at(-1) === numbers.length, `${place} after ${done}: ${text}`)
    assert.equal(/fly/.test(text), Boolean(WORLD[place].town && place !== 'home' && done >= 3), place)
    if (place === 'town1') assert.equal(/gym here is closed/.test(text), done < 7)
    if (/fly/.test(text)) {
      const view = await poke.play('g', A, number({ text }, 'fly'))
      assert.ok([...view.text.matchAll(/\*(\d+)\* /g)].length <= 9)
      assert.match((await poke.play('g', A, '1')).text, /📍 \*Place/)
    }
  }
})
test('every place can be reached, and saves from the first version go on', async () => {
  const beaten = new Set(), seen = new Set(['home'])
  for (let before = -1; before !== seen.size + beaten.size;) {
    before = seen.size + beaten.size
    for (const key of seen) {
      for (const to of WORLD[key].to) if (!WORLD[to].needs || beaten.has(WORLD[to].needs)) seen.add(to)
      if (!WORLD[key].gymNeeds || beaten.has(WORLD[key].gymNeeds)) for (const trainer of WORLD[key].trainers ?? []) beaten.add(trainer)
    }
  }
  assert.deepEqual([seen.size, beaten.size, BADGES.length], [Object.keys(WORLD).length, Object.keys(TRAINERS).length - 1, 8])
  const { poke, save } = await withTeams({ 'a@lid': [[4, 15]] }, { 'a@lid': { place: 'road3', beaten: ['rival1', 'bug1', 'gym1', 'leader1'] } })
  assert.match((await poke.open('g', A, 'Asha')).text, /🏅 1/)
  assert.deepEqual(save('a@lid').visited, ['home', 'town1', 'town2'])
})

test('a number only counts for the screen it was typed under', async () => {
  const { poke, save, timers, said } = await withTeams({ 'a@lid': [[4, 12], [16, 9]], 'b@lid': [[7, 9]] })
  await poke.open('g', A, 'Asha')
  // Sent twice because the bot was slow: the second one was meant for the same screen.
  const typed = [1, 2].map(() => poke.isInput('g', A, '2'))
  assert.match((await poke.play('g', A, '2', typed[0])).text, /the gym trainer/)
  assert.equal(await poke.play('g', A, '2', typed[1]), null)
  // A fight that begins or ends meanwhile doesn't get it either.
  const early = poke.isInput('g', A, '1')
  poke.invite('g', A, B, 'Asha')
  await poke.accept('g', B, 'Bo')
  assert.equal(await poke.play('g', A, '1', early), null)
  // During a fight, /poke shows the fight, because that's what numbers are for.
  assert.match((await poke.open('g', A, 'Asha')).text, /BATTLE\*\nthis one first/)
  const late = poke.isInput('g', A, '1') ?? poke.isInput('g', B, '1')
  poke.giveUp('g', A)
  assert.equal(await poke.play('g', A, '1', late), null)

  // Someone who answered in time doesn't lose because the bot was busy.
  poke.invite('g', A, B, 'Asha')
  await poke.accept('g', B, 'Bo')
  const waiting = poke.isInput('g', A, '1') ? A : B, input = poke.isInput('g', waiting, '1')
  poke.hear(input)
  timers.length = 0
  poke.giveUp('g', A)
  poke.invite('g', A, B, 'Asha')
  await poke.accept('g', B, 'Bo')
  poke.hear(poke.isInput('g', A, '1') ?? poke.isInput('g', B, '1'))
  timers[0]()
  assert.deepEqual([said.length, poke.isBusy('g'), timers.length], [0, true, 2])
  await poke.play('g', poke.isInput('g', A, '1') ? A : B, '1')
  timers[1]()
  assert.deepEqual([said.length, poke.isBusy('g')], [0, true])
  assert.equal(save('a@lid').party.length, 2)
})
test('nothing gets lost or stuck when the internet goes away at a bad moment', async () => {
  const { poke, save } = await withTeams({ 'a@lid': [[10, 12], [16, 9]], 'b@lid': [[7, 9]] })
  poke.invite('g', A, B, 'Asha', 'trade')
  await poke.accept('g', B, 'Bo')
  for (const who of [A, B, A]) await poke.play('g', who, '1')
  const teams = () => JSON.stringify([save('a@lid').party, save('b@lid').party]), before = teams()
  online = false
  try { await assert.rejects(poke.play('g', B, '1')) } finally { online = true }
  assert.deepEqual([teams(), poke.isBusy('g')], [before, true])
  assert.match((await poke.play('g', B, '1')).text, /evolved into Mon11/)

  // One that would evolve does it after the next fight instead.
  const other = await withTeams({ 'a@lid': [[7, 30], [4, 6]] }, { 'a@lid': { place: 'road1' } })
  await other.poke.open('g', A, 'Asha')
  other.data.ahead = async () => {}
  const fight = async () => { let view = await other.poke.play('g', A, '1'); while (other.save('a@lid').battle) view = await other.poke.play('g', A, number(view, 'Hit') ?? '1'); return view }
  const need = other.data.need
  other.data.need = async (part, keys) => { if (part === 'species' && keys.includes(5)) throw new Error('offline'); return need(part, keys) }
  while (other.save('a@lid').party[1].level < 7) assert.doesNotMatch((await fight()).text, /evolved|undefined/)
  other.data.need = need
  assert.match((await fight()).text, /Mon4 evolved into Mon5/)
  assert.deepEqual([other.save('a@lid').party[1].id, other.save('a@lid').pending.filter(({ evolve }) => evolve)], [5, []])

  // Something that hangs doesn't hold up the chat.
  const slow = createPokedata({ dir: mkdtempSync(path.join(dir, 'slow-')), get: () => new Promise(resolve => setTimeout(resolve, 300, new Response('{}'))), patience: 20, retryAfter: 1 })
  await assert.rejects(slow.need('species', [1]), error => error.isLoading)
})
test('a team that all fainted, a full box, and a fight without end have a way out', async () => {
  const fainted = { hp: 0 }, box = Array.from({ length: 17 }, (_, index) => ({ ...makeMon(freshBox, 7, index + 1, () => 0), uid: 100 + index }))
  const { poke, save, file, make, data } = await withTeams({ 'a@lid': [[4, 12]] }, { 'a@lid': { place: 'road1', box, beaten: ['rival1'] } })
  const change = async over => { const all = JSON.parse(readFileSync(file, 'utf8')); Object.assign(all.dm['a@lid'], over); writeFileSync(file, JSON.stringify(all)); return make() }
  let now = await change({ party: [{ ...save('a@lid')?.party[0], ...fainted }] })
  await now.open('g', A, 'Asha')
  assert.match((await now.play('g', A, '1')).text, /whole team fainted/)
  // Saves that got stuck like that before.
  now = await change({ battle: { foes: [box[0]], foe: 0, me: -1, mine: freshSide(), theirs: freshSide() }, mode: 'battle' })
  assert.match((await now.open('g', A, 'Asha')).text, /📍/)

  now = await change({ place: 'town1', battle: null, mode: 'place' })
  let view = await now.open('g', A, 'Asha')
  view = await now.play('g', A, number(view, 'box'))
  const seen = new Set()
  for (let i = 0; i < 3; i++) { for (const [, level] of view.text.matchAll(/Mon7 lv (\d+)$/gm)) seen.add(level); view = await now.play('g', A, number(view, 'more')) }
  assert.equal(seen.size, 17)
  assert.ok(Math.max(...[...view.text.matchAll(/\*(\d+)\* /g)].map(([, value]) => Number(value))) <= 9)

  // Neither of them has a move that hurts.
  const harmless = id => ({ ...makeMon(data, id, 12, () => 0), moves: [2] })
  now = await change({ party: [harmless(4)], money: 100, battle: { trainer: 'bug1', foes: [harmless(7)], foe: 0, me: 0, mine: freshSide(), theirs: freshSide() }, mode: 'battle' })
  view = await now.open('g', A, 'Asha')
  for (let i = 0; i < 20; i++) { assert.equal(number(view, 'give up'), undefined); view = await now.play('g', A, '1') }
  view = await now.play('g', A, number(view, 'give up'))
  assert.match(view.text, /you gave up.*lost \$20/)
  assert.deepEqual([save('a@lid').battle, save('a@lid').money, save('a@lid').beaten], [null, 80, ['rival1']])
})
test('deleting a journey ends the trade, and an invitation waits until nobody is busy', async () => {
  const C = ['c@lid'], { poke, file } = await withTeams({ 'a@lid': [[10, 12]], 'b@lid': [[7, 9]], 'c@lid': [[7, 9]] })
  poke.invite('g', A, B, 'Asha', 'trade')
  poke.invite('g', A, C, 'Asha')
  await poke.accept('g', B, 'Bo')
  assert.equal((await poke.accept('g', C, 'Cy')).text, LINES.pokeBusy)
  assert.equal(poke.reset('g', A.slice(0, 1).concat('a@lid')), LINES.pokeTradeOff)
  assert.deepEqual([poke.isBusy('g'), poke.hasTeam('g', A), Object.keys(JSON.parse(readFileSync(file, 'utf8')).dm)], [false, false, ['b@lid', 'c@lid']])
  // Whoever asked is gone now.
  assert.equal(await poke.accept('g', C, 'Cy'), null)
  poke.invite('g', B, C, 'Bo')
  assert.match((await poke.accept('g', C, 'Cy')).text, /BATTLE/)
})
test('one fight makes someone evolve once, and asks about a move once', async () => {
  const data = freshData()
  await data.need('species', [4, 5, 7])
  const { poke, save, file, make } = await withTeams({ 'a@lid': [[4, 6]] }, { 'a@lid': { place: 'road1' } })
  const all = JSON.parse(readFileSync(file, 'utf8')), p = all.dm['a@lid'], mon = p.party[0]
  Object.assign(mon, { moves: [1, 2, 4, 5], hp: 0 })
  p.party.push({ ...makeMon(data, 4, 30, () => 0), uid: 'strong', moves: [1] })
  Object.assign(p, { mode: 'battle', battle: { foes: [{ ...makeMon(data, 7, 2, () => 0), hp: 1 }], foe: 0, me: 1, mine: freshSide(), theirs: freshSide() }, pending: [{ uid: mon.uid, evolve: 5 }, { uid: mon.uid, evolve: 5 }, { uid: mon.uid, move: 3 }] })
  writeFileSync(file, JSON.stringify(all))
  const next = make()
  await next.open('g', A, 'Asha')
  const { text } = await next.play('g', A, '1')
  assert.equal(text.match(/evolved into/g).length, 1)
  assert.deepEqual([save('a@lid').pending, save('a@lid').party[0].id, save('a@lid').party[0].hp], [[{ uid: mon.uid, move: 3 }], 5, 0])
})

test('journeys move to the private chat, and the group they came from hears about badges', async () => {
  const { said, file, data } = await withTeams({ 'a@lid': [[4, 90]] }, { 'a@lid': { beaten: ['rival1', 'gym1'] } })
  // A save from a group, with a weaker second one in another group.
  const all = JSON.parse(readFileSync(file, 'utf8'))
  writeFileSync(file, JSON.stringify({ 'one@g.us': { 'a@lid': { ...all.dm['a@lid'], group: undefined } }, 'two@g.us': { 'a@lid': { ...all.dm['a@lid'], party: [], caught: [], group: undefined } } }))
  const moved = createPoke({ data, store: openStore(file), coins: createCoins(`${file}.c2`), random: () => 0, announce: (jid, text) => said.push([jid, text]), today: () => 'today' }), saved = JSON.parse(readFileSync(file, 'utf8'))
  assert.deepEqual([saved.dm['a@lid'].group, Object.keys(saved).sort()], ['one@g.us', ['dm', 'two@g.us']])
  assert.equal(moved.groupOf(A), 'one@g.us')
  // Numbers for the journey only count in private.
  let view = await moved.open('a@lid', A, 'Asha')
  assert.equal(moved.isInput('one@g.us', A, '1'), null)
  view = await moved.play('a@lid', A, number(view, 'gym'))
  for (let i = 0; i < 10 && !/badge/.test(view.text); i++) view = await moved.play('a@lid', A, number(view, 'Bite') ?? '1')
  assert.match(view.text, /badge 1 of 8/)
  assert.deepEqual(said.at(-1), ['one@g.us', LINES.pokeBragBadge('Asha', 1, BADGES.length, 'Place 231')])
})

test('in a group /poke points to the private chat, and friends meet in groups', async () => {
  const { poke } = setup(), sent = []
  const run = (args, isGroup) => pokeCommands({ request: { sender: A, name: 'Asha' }, args, chatId: isGroup ? 'grp@g.us' : 'a@lid', send: async content => { sent.push(content.text) }, say: async text => { sent.push(text) }, poke, chat: { isGroup, me: ['5550001@s.whatsapp.net', 'bot@lid'], show: async view => { sent.push(view.text) } } }).poke()
  assert.equal(poke.isKnown(A), false)
  await run('', true)
  assert.equal(sent.at(-1), LINES.pokeInDm('https://wa.me/5550001?text=%2Fpoke'))
  assert.deepEqual([poke.isKnown(A), poke.groupOf(A)], [true, 'grp@g.us'])
  await run('battle', false)
  assert.equal(sent.at(-1), LINES.pokeFriendsInGroup)
  await run('', false)
  assert.match(sent.at(-1), /who do you pick/)
})
