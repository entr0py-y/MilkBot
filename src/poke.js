import { randomInt } from 'node:crypto'
import { teamPicture } from './pokeart.js'
import { catchChance, chooseMove, endTurn, expFor, freshSide, gainExp, makeMon, maxHp, speedOf, useMove } from './pokebattle.js'
import { oneOf, tag } from './fun.js'
import { personOf } from './play.js'
import { BADGES, payOf, STARTERS, TRAINERS, WORLD } from './pokeworld.js'
import { LINES } from './voice.js'

const ACTIVE_MS = 5 * 60_000
const INVITE_MS = 3 * 60_000
const DUEL_TURN_MS = 90_000
const HEARD_MS = 5000
const DUEL_LEVEL = 20
const DUEL_PRIZE = 900
const BADGE_PRIZE = 1500
const TEAM = 6
const BOX_SHOWN = 8
/** After this many turns against a trainer, giving up is an option. Two that can't hurt each other would go on forever. */
const LONG_FIGHT = 20
const HEAL = 20
const FLY_FROM = 3
const PRICES = { ball: 200, potion: 300 }
const LOG_LINES = 9
/** Every journey lives here, played in the bot's private chat. Fights and trades between friends happen in a group. */
const JOURNEYS = 'dm'
/** Catches worth telling the group about. */
const LEGENDS = [144, 145, 146, 150, 151]
const DEX_GOALS = [50, 100, 151]
const isGroupChat = chat => String(chat).endsWith('@g.us')

const bar = (hp, most) => { const full = hp ? Math.max(1, Math.round(hp / most * 8)) : 0; return '█'.repeat(full) + '░'.repeat(8 - full) }
const STATUS = { poison: ' psn', burn: ' brn', paralysis: ' par', sleep: ' slp', freeze: ' frz' }
const cleanName = name => (name ?? '').replace(/[*_~`]/g, '').trim() || 'trainer'

/**
 * A journey per person, played in private by texting the number of an option. The group they play from hears about the big moments.
 * Every screen is worked out from the save alone, so a restart in the middle of a fight changes nothing.
 * `later(act, ms)` runs a timer, and `announce(chat, text)` says something nobody asked for right now.
 * `findGroup(ids)` looks for a group someone is in, for journeys started in private before they ever played in one.
 */
export function createPoke({ data, store, coins, random = randomInt, now = Date.now, later = setTimeout, announce = () => {}, picture = teamPicture, today = () => '', mark = () => {}, beat = () => {}, findGroup = async () => null }) {
  const saves = store.data
  const duels = new Map(), trades = new Map()
  let invites = []
  /** How many screens each journey, fight and trade showed so far. A number only counts for the one it was typed under. */
  const shown = new WeakMap()
  const turnPage = game => shown.set(game, (shown.get(game) ?? 0) + 1)

  /** WhatsApp sometimes shows only one of a person's ids, so any of them counts. Whoever ended up with two journeys goes on with the longer one. */
  const isSame = (ids, others) => ids?.some(id => others.includes(id))
  const saveIn = (chat, ids) => Object.values(saves[chat] ?? {}).filter(p => isSame(p.ids, ids)).sort((a, b) => b.caught.length - a.caught.length)[0]
  const journeyOf = ids => saveIn(JOURNEYS, ids)
  /** Journeys used to live in groups. Each person takes their furthest one along, and remembers that group as theirs. */
  function moveIn() {
    const old = Object.entries(saves).filter(([chat]) => chat !== JOURNEYS).flatMap(([chat, people]) => Object.entries(people).map(([key, p]) => ({ chat, key, p })))
    for (const { chat, key, p } of old.sort((a, b) => b.p.caught.length - a.p.caught.length)) {
      const mine = saves[JOURNEYS] ??= {}
      if (journeyOf(p.ids) || mine[key]) continue
      mine[key] = { ...p, group: p.group ?? (isGroupChat(chat) ? chat : null), open: 0 }
      delete saves[chat][key]
      if (!Object.keys(saves[chat]).length) delete saves[chat]
    }
    if (old.length) store.save()
  }
  moveIn()
  /** Says something in the group someone plays from. */
  const brag = (p, text) => { if (p.group) announce(p.group, text) }
  const name = mon => data.species(mon.id).name
  const status = mon => `${bar(mon.hp, maxHp(data, mon))} ${mon.hp}/${maxHp(data, mon)}${STATUS[mon.status] ?? ''}`
  const line = mon => `${name(mon)} lv ${mon.level} ${mon.hp ? status(mon) : 'fainted'}`
  const placeName = key => data.place(WORLD[key].at)?.name ?? key
  const isAlive = mon => mon.hp > 0
  const heal = mon => { mon.hp = maxHp(data, mon); mon.status = null; mon.nap = 0 }
  const lead = p => p.party.findIndex(isAlive)
  const counterOf = starter => STARTERS[(STARTERS.indexOf(starter) + 1) % STARTERS.length]
  const badgesOf = p => BADGES.filter(key => p.beaten.includes(key)).length
  /** The strongest someone may be handed, so a friend's champion can't walk them through every gym. */
  const highest = p => Math.min(100, 20 + 10 * badgesOf(p))
  const teamOf = (p, key) => TRAINERS[key].team.map(([id, level, stage = 0]) => [id === 'counter' ? counterOf(p.starter) + stage : id, level])

  /** Everything a save mentions. Quick when it's on this device already, which it is after the first time. */
  async function ready(p) {
    const mons = p ? [...p.party, ...p.box, ...p.battle?.foes ?? []] : []
    const near = p ? [p.place, ...WORLD[p.place].to, ...p.visited ?? []] : ['home']
    // One that evolved can know moves its new kind never learns.
    const moves = [...mons.flatMap(({ moves }) => moves), ...(p?.pending ?? []).flatMap(({ move }) => move ?? [])]
    await Promise.all([data.need('places', near.map(key => WORLD[key].at)), data.need('species', [...STARTERS, ...mons.map(({ id }) => id)]), data.need('moves', moves)])
  }
  /** Who could turn up next, fetched while the player is still reading. */
  function warm(p) {
    const near = [p.place, ...WORLD[p.place].to]
    const wild = near.flatMap(key => data.place(WORLD[key].at)?.wild ?? []).map(({ id }) => id)
    const teams = p.starter ? [...p.place === 'home' ? ['rival1'] : [], ...near.flatMap(key => WORLD[key].trainers ?? [])].flatMap(key => teamOf(p, key)).map(([id]) => id) : []
    const grown = p.party.flatMap(({ id }) => [data.species(id)?.evolves?.to ?? [], data.species(id)?.trades ?? []].flat())
    data.ahead('species', [...wild, ...teams, ...grown]).catch(error => console.error('Could not load ahead:', error.message))
  }

  /** Saves from before there was flying: every town up to the furthest one they must have been in. */
  const visitedBefore = p => p.beaten.includes('leader1') || p.place === 'town2' || p.home === 'town2' ? ['home', 'town1', 'town2'] : p.place === 'home' ? ['home'] : ['home', 'town1']

  // ---- fights against the computer

  async function begin(p, foes, trainer) {
    p.battle = { foes, trainer, foe: 0, me: lead(p), mine: freshSide(), theirs: freshSide() }
    p.mode = 'battle'
    p.runs = 0
    return trainer ? [`${TRAINERS[trainer].who} sent out *${name(foes[0])}*`, `go, ${name(p.party[p.battle.me])}`] : [`a wild *${name(foes[0])}* appeared`]
  }
  async function meetWild(p) {
    const { wild } = data.place(WORLD[p.place].at)
    let roll = random(wild.reduce((sum, { chance }) => sum + chance, 0))
    const { id, min, max } = wild.find(({ chance }) => (roll -= chance) < 0)
    await data.need('species', [id])
    return begin(p, [makeMon(data, id, min + random(max - min + 1), random)])
  }
  async function meetTrainer(p, key) {
    const team = teamOf(p, key)
    await data.need('species', team.map(([id]) => id))
    return begin(p, team.map(([id, level]) => makeMon(data, id, level, random)), key)
  }
  const sides = p => {
    const { battle } = p, mine = p.party[battle.me], theirs = battle.foes[battle.foe]
    return [{ mon: mine, ...battle.mine, label: name(mine) }, { mon: theirs, ...battle.theirs, label: `${battle.trainer ? 'their' : 'the wild'} ${name(theirs)}` }]
  }

  async function grow(p, mon, amount, log, loud) {
    const reached = gainExp(data, mon, amount)
    if (loud) log.push(`${name(mon)} got ${amount} exp`)
    for (const level of reached) {
      log.push(`*${name(mon)} is level ${level} now*`)
      for (const [, move] of data.species(mon.id).learns.filter(([at]) => at === level)) learn(p, mon, move, log)
    }
    const { evolves } = data.species(mon.id)
    if (reached.length && evolves && mon.level >= evolves.level && !p.pending.some(({ uid, evolve }) => evolve && uid === mon.uid)) p.pending.push({ uid: mon.uid, evolve: evolves.to })
  }
  function learn(p, mon, move, log) {
    if (mon.moves.includes(move) || p.pending.some(each => each.uid === mon.uid && each.move === move)) return
    if (mon.moves.length < 4) { mon.moves.push(move); log.push(`${name(mon)} learned *${data.move(move).name}*`) }
    else p.pending.push({ uid: mon.uid, move })
  }

  /** After a fight: evolutions happen by themselves, and a fifth move needs a decision. */
  async function settle(p, log) {
    const waiting = []
    for (const each of p.pending.filter(({ evolve }) => evolve)) {
      const mon = p.party.find(({ uid }) => uid === each.uid)
      if (!mon || data.species(mon.id).evolves?.to !== each.evolve) continue
      // Without internet it evolves after the next fight. That's no reason to lose this one.
      try { await data.need('species', [each.evolve]) } catch { waiting.push(each); continue }
      const before = name(mon), missing = maxHp(data, mon) - mon.hp
      mon.id = each.evolve
      mon.hp = mon.hp && Math.max(1, maxHp(data, mon) - missing)
      if (!p.caught.includes(mon.id)) p.caught.push(mon.id)
      log.push(`✨ *${before} evolved into ${name(mon)}!*`)
      for (const [, move] of data.species(mon.id).learns.filter(([at]) => at === mon.level)) learn(p, mon, move, log)
    }
    p.pending = [...p.pending.filter(({ move, uid }) => move && p.party.some(mon => mon.uid === uid)), ...waiting]
  }
  async function finishBattle(p, log) {
    p.battle = null
    p.mode = 'place'
    for (const mon of p.party) { mon.status = null; mon.nap = 0 }
    await settle(p, log)
  }

  async function foeDown(p, log) {
    const { battle } = p, foe = battle.foes[battle.foe]
    log.push(`*${battle.trainer ? 'their' : 'the wild'} ${name(foe)} fainted*`)
    const amount = expFor(data, foe, !battle.trainer)
    for (const [index, mon] of p.party.entries()) if (isAlive(mon)) await grow(p, mon, index === battle.me ? amount : Math.floor(amount / 2), log, index === battle.me)
    if (battle.foe + 1 < battle.foes.length) {
      battle.foe++
      battle.theirs = freshSide()
      log.push(`${TRAINERS[battle.trainer].who} sent out *${name(battle.foes[battle.foe])}*`)
      return
    }
    if (battle.trainer) {
      const { who, badge } = TRAINERS[battle.trainer], pay = payOf(battle.trainer)
      p.beaten.push(battle.trainer)
      p.money += pay
      log.push(`you beat ${who}, +$${pay}`)
      if (badge) {
        const { paid } = coins.earn(p.group, p.ids, BADGE_PRIZE, today(), null, 'poke badge')
        log.push(LINES.pokeBadge(badgesOf(p), BADGES.length, paid))
        brag(p, LINES.pokeBragBadge(p.name, badgesOf(p), BADGES.length, placeName(p.place)))
      }
    } else {
      p.money += foe.level * 8
      log.push(`you found $${foe.level * 8}`)
    }
    await finishBattle(p, log)
  }
  async function mineDown(p, log) {
    log.push(`*${name(p.party[p.battle.me])} fainted*`)
    if (lead(p) >= 0) { p.mode = 'switch'; return }
    await loseFight(p, log, LINES.pokeBlackout)
  }
  async function loseFight(p, log, says) {
    const lost = Math.floor(p.money * 0.2)
    p.money -= lost
    p.place = p.home
    p.pending = p.pending.filter(({ move }) => move)
    p.party.forEach(heal)
    log.push(says(lost))
    await finishBattle(p, log)
  }

  /** One turn: what the player does, what the foe does, and who is still standing. */
  async function turn(p, act) {
    const log = [], { battle } = p
    const [me, foe] = sides(p)
    battle.turns = (battle.turns ?? 0) + 1
    if (act.move) {
      const mine = data.move(act.move), theirs = chooseMove(data, foe, me, random)
      const first = mine.priority !== theirs.priority ? mine.priority > theirs.priority : speedOf(data, me) === speedOf(data, foe) ? random(2) === 0 : speedOf(data, me) > speedOf(data, foe)
      const order = first ? [[me, foe, mine], [foe, me, theirs]] : [[foe, me, theirs], [me, foe, mine]]
      for (const [attacker, defender, move] of order) if (attacker.mon.hp > 0 && defender.mon.hp > 0) useMove(data, attacker, defender, move, random, log)
    } else {
      if (act.ball) {
        p.items.ball--
        const works = random(10_000) < catchChance(data, foe.mon, badgesOf(p)) * 100
        if (works) {
          log.push(`gotcha! *${name(foe.mon)} was caught*`)
          if (!p.caught.includes(foe.mon.id)) {
            p.caught.push(foe.mon.id)
            if (LEGENDS.includes(foe.mon.id)) brag(p, LINES.pokeBragLegend(p.name, name(foe.mon)))
            else if (DEX_GOALS.includes(p.caught.length)) brag(p, LINES.pokeBragDex(p.name, p.caught.length))
          }
          if (p.party.length < TEAM) p.party.push(foe.mon)
          else { heal(foe.mon); p.box.push(foe.mon); log.push('your team is full, so it went to the box') }
          await finishBattle(p, log)
          return log
        }
        log.push(oneOf(LINES.pokeEscaped)(name(foe.mon)))
      }
      if (act.potion) log.push(usePotion(p, me.mon))
      if (act.run) {
        // Every try makes the next one easier, so nobody is stuck in a fight they don't want.
        if (speedOf(data, me) >= speedOf(data, foe) || random(100) < 45 + 25 * p.runs) {
          log.push('you got away')
          await finishBattle(p, log)
          return log
        }
        p.runs++
        log.push("couldn't get away")
      }
      if (act.swap !== undefined) {
        const next = p.party[act.swap]
        log.push(`${me.label}, come back. go, *${name(next)}*`)
        battle.me = act.swap
        battle.mine = freshSide()
      }
      const [now] = sides(p)
      useMove(data, foe, now, chooseMove(data, foe, now, random), random, log)
    }
    const [mine, theirs] = sides(p)
    endTurn(data, mine, theirs, log)
    endTurn(data, theirs, mine, log)
    // Both can go down at once. The player's side decides then, like in the games.
    if (mine.mon.hp <= 0 && lead(p) < 0) await mineDown(p, log)
    else {
      if (theirs.mon.hp <= 0) await foeDown(p, log)
      if (p.battle && mine.mon.hp <= 0) await mineDown(p, log)
    }
    return log
  }
  function usePotion(p, mon) {
    // They grow with the badges, so there's no need for five kinds of them.
    const healed = Math.min(HEAL * (1 + badgesOf(p)), maxHp(data, mon) - mon.hp)
    p.items.potion--
    mon.hp += healed
    return `${name(mon)} got ${healed} hp back`
  }

  function arrive(p, key) {
    p.place = key
    p.mode = 'place'
    if (WORLD[key].town) {
      p.home = key
      if (!p.visited.includes(key)) p.visited.push(key)
    }
    return []
  }

  // ---- screens: what a save looks like, and what each number does

  const go = mode => () => { mode.p.mode = mode.to; return [] }
  function screen(p) {
    const back = [`back`, go({ p, to: p.battle ? 'battle' : 'place' })]
    const items = [`ball x${p.items.ball}`, `potion x${p.items.potion}`]

    if (p.mode === 'start') {
      return { text: [LINES.pokeWelcome], options: STARTERS.map(id => [data.species(id).name, async () => {
        // The first fight comes right away, so it has to be there before anything is decided.
        await data.need('species', [counterOf(id)])
        const mon = makeMon(data, id, 5, random)
        Object.assign(p, { starter: id, party: [mon], caught: [id], mode: 'place' })
        return [`you chose *${name(mon)}*`, 'your rival grabs the one that beats it. typical', ...await meetTrainer(p, 'rival1')]
      }]) }
    }

    if (p.mode === 'battle') {
      const [me, foe] = sides(p), { battle } = p
      const usable = me.mon.moves.map(id => [data.move(id).name, () => turn(p, { move: id })])
      return {
        text: [`${line(foe.mon)}${battle.foes.length > 1 ? ` (${battle.foes.length - battle.foe} left)` : ''}`, `${line(me.mon)} (you)`],
        options: [
          ...usable,
          ...(!battle.trainer && p.items.ball ? [[items[0], () => turn(p, { ball: true })]] : []),
          ...(p.items.potion && me.mon.hp < maxHp(data, me.mon) ? [[items[1], () => turn(p, { potion: true })]] : []),
          ...(p.party.some((mon, index) => index !== battle.me && isAlive(mon)) ? [['swap', go({ p, to: 'swap' })]] : []),
          ...(battle.trainer ? [] : [['run', () => turn(p, { run: true })]]),
          ...(battle.trainer && battle.turns >= LONG_FIGHT ? [['give up', async () => { const log = []; await loseFight(p, log, LINES.pokeGaveUp); return log }]] : [])
        ]
      }
    }
    if (p.mode === 'swap' || p.mode === 'switch') {
      const others = p.party.flatMap((mon, index) => index !== p.battle.me && isAlive(mon) ? [[mon, index]] : [])
      return {
        text: [`who's next against ${name(p.battle.foes[p.battle.foe])}?`],
        options: [...others.map(([mon, index]) => [line(mon), async () => {
          const forced = p.mode === 'switch'
          p.mode = 'battle'
          if (!forced) return turn(p, { swap: index })
          p.battle.me = index
          p.battle.mine = freshSide()
          return [`go, *${name(mon)}*`]
        }]), ...(p.mode === 'swap' ? [back] : [])],
        rows: true
      }
    }

    const wanted = p.pending.find(({ move }) => move)
    if (wanted) {
      const mon = p.party.find(({ uid }) => uid === wanted.uid), move = data.move(wanted.move)
      const drop = () => { p.pending = p.pending.filter(each => each !== wanted) }
      return {
        text: [`${name(mon)} wants to learn *${move.name}* (${move.type}${move.power ? `, power ${move.power}` : ''}), but it already knows 4 moves. forget which?`],
        options: [...mon.moves.map((id, index) => [data.move(id).name, () => { drop(); mon.moves[index] = move.id; return [`forgot ${data.move(id).name}, learned *${move.name}*`] }]), ['none, skip it', () => { drop(); return [`${name(mon)} didn't learn ${move.name}`] }]]
      }
    }

    if (p.mode === 'bag') {
      return {
        text: [`$${p.money}, ${items.join(', ')}`, ...(p.items.potion ? ['potion for who?'] : ['no potions left. towns sell them'])],
        options: [...(p.items.potion ? p.party.filter(mon => isAlive(mon) && mon.hp < maxHp(data, mon)).map(mon => [line(mon), () => [usePotion(p, mon)]]) : []), back], rows: true
      }
    }
    if (p.mode === 'team') {
      return {
        image: p.party, text: ['number = goes first'],
        options: [...p.party.map((mon, index) => [name(mon), () => { p.party.unshift(...p.party.splice(index, 1)); p.mode = 'place'; return [`${name(mon)} goes first now`] }]), back]
      }
    }
    if (p.mode === 'shop') {
      const buy = (item, count) => [`${count} ${item}${count > 1 ? 's' : ''} $${PRICES[item] * count}`, () => {
        if (p.money < PRICES[item] * count) return ["you can't afford that"]
        p.money -= PRICES[item] * count
        p.items[item] += count
        return [`bought ${count} ${item}${count > 1 ? 's' : ''}`]
      }]
      return { text: [`you have $${p.money}, ${items.join(', ')}`], options: [buy('ball', 1), buy('ball', 5), buy('potion', 1), buy('potion', 5), back] }
    }
    if (p.mode === 'box') {
      // The newest first, and when they don't all fit, one of the numbers turns the page.
      const newest = [...p.box].reverse(), size = BOX_SHOWN - 1, pages = p.box.length > BOX_SHOWN ? Math.ceil(p.box.length / size) : 1, page = (p.page ?? 0) % pages
      const shown = pages > 1 ? newest.slice(page * size, (page + 1) * size) : newest
      return {
        text: [p.party.length < TEAM ? 'who joins the team?' : `who joins? ${name(p.party.at(-1))} goes in the box instead`],
        options: [...shown.map(mon => [`${name(mon)} lv ${mon.level}`, () => {
          p.box = p.box.filter(other => other !== mon)
          const out = p.party.length < TEAM ? null : p.party.pop()
          if (out) { heal(out); p.box.push(out) }
          p.party.push(mon)
          p.mode = 'place'
          return [`${name(mon)} joined the team${out ? `, ${name(out)} is in the box` : ''}`]
        }]), ...(pages > 1 ? [[`more (${page + 1} of ${pages})`, () => { p.page = page + 1; return [] }]] : []), back], rows: true
      }
    }

    if (p.mode === 'fly') {
      const towns = p.visited.filter(key => key !== p.place && key !== 'home')
      return { text: ['fly where?'], options: [...towns.map(key => [placeName(key), () => arrive(p, key)]), back] }
    }

    const here = WORLD[p.place], open = to => !WORLD[to].needs || p.beaten.includes(WORLD[to].needs)
    const gymOpen = !here.gymNeeds || p.beaten.includes(here.gymNeeds)
    const next = gymOpen && here.trainers?.find(key => !p.beaten.includes(key))
    const locked = here.to.find(to => !open(to)), badges = badgesOf(p)
    /** Nobody can fight for someone whose whole team fainted, like after a trade. */
    const fight = begin => () => lead(p) < 0 ? [LINES.pokeAllDown] : begin()
    const hint = !gymOpen ? ['the gym here is closed. come back with 7 badges'] : locked ? [here.gym === WORLD[locked].needs ? 'the road ahead opens once you beat the gym' : `the way to ${placeName(locked)} is closed for now`] : []
    return {
      text: [`📍 *${placeName(p.place)}*`, `${name(p.party[Math.max(0, lead(p))])} goes first. ${badges ? `🏅 ${badges}, ` : ''}$${p.money}, ${items.join(', ')}`, ...hint],
      options: [
        ...(here.town ? [['heal everyone', () => { p.party.forEach(heal); p.home = p.place; return ['everyone is healthy again'] }]] : [[here.cave ? 'look around' : 'search the grass', fight(() => meetWild(p))]]),
        ...(next ? [[here.gym && !next.startsWith('rival') ? `gym: ${TRAINERS[next].who}` : `fight ${TRAINERS[next].who}`, fight(() => meetTrainer(p, next))]] : []),
        ...here.to.filter(open).map(to => [`go to ${placeName(to)}`, () => arrive(p, to)]),
        ...(here.shop ? [['shop', go({ p, to: 'shop' })]] : []),
        ['team', go({ p, to: 'team' })],
        ...(here.town && p.place !== 'home' && badges >= FLY_FROM ? [['fly', go({ p, to: 'fly' })]] : []),
        ...(p.party.some(mon => mon.hp < maxHp(data, mon)) && !here.town ? [['bag', go({ p, to: 'bag' })]] : []),
        ...(here.town && p.box.length ? [['box', () => { p.mode = 'box'; p.page = 0; return [] }]] : [])
      ]
    }
  }

  const numbered = ({ options, rows }) => {
    const all = options.map(([label], index) => `*${index + 1}* ${label}`)
    if (rows) return all.join('\n')
    // Two or three short ones share a line, so the screen stays small.
    const lines = ['']
    for (const each of all) {
      if (lines.at(-1) && lines.at(-1).length + each.length > 38) lines.push('')
      lines[lines.length - 1] += `${lines.at(-1) ? '   ' : ''}${each}`
    }
    return lines.join('\n')
  }
  async function draw(p, log = []) {
    const view = screen(p)
    const text = [`🎮 *${p.name}*`, ...(log.length ? [...log.slice(-LOG_LINES), ''] : []), ...view.text, '', numbered(view)].join('\n')
    if (!view.image) return { text }
    return { text, image: await picture(await Promise.all(view.image.map(async mon => ({ name: name(mon), level: mon.level, hp: mon.hp, most: maxHp(data, mon), type: data.species(mon.id).types[0], sprite: await data.sprite(mon.id) })))) }
  }

  // ---- fights between friends

  /** The fight or trade someone is in. */
  const gameOf = (games, chat, sender) => { const game = games.get(chat); return game?.players.some(({ ids }) => isSame(ids, sender)) ? game : null }
  /** Whether a game waits for this person. */
  const isTurnOf = ({ players }, turn, sender) => isSame(players[turn].ids, sender)
  const duelSide = player => ({ mon: player.mons[player.at], ...player.side, label: `${player.name}'s ${name(player.mons[player.at])}` })
  function duelScreen(duel, log = []) {
    const player = duel.players[duel.turn], mon = player.mons[player.at]
    const options = duel.swapping
      ? [...player.mons.flatMap((other, index) => index !== player.at && isAlive(other) ? [[line(other), { swap: index }]] : []), ['back', { back: true }]]
      : [...mon.moves.map(id => [data.move(id).name, { move: id }]), ...(player.mons.some((other, index) => index !== player.at && isAlive(other)) ? [['swap', { choose: true }]] : [])]
    const text = ['⚔️ *BATTLE*', ...(log.length ? [...log.slice(-LOG_LINES), ''] : []),
      ...duel.players.map(({ name: who, mons, at }) => `${who}: ${line(mons[at])} (${mons.filter(isAlive).length} left)`), '', `*${player.name}*, your move`, numbered({ options, rows: duel.swapping })].join('\n')
    return { options, text }
  }
  function endDuel(chat, winner, loser) {
    duels.delete(chat)
    mark(chat, winner.ids, winner.name, 'pokeWins')
    beat(chat, 'a poke battle', [winner], [loser])
    const { paid } = coins.earn(chat, winner.ids, DUEL_PRIZE, today(), null, 'poke duel')
    return LINES.pokeWon(winner.name, loser.name, paid)
  }
  /** Calls `over` when nothing was played in a fight or a trade for too long. */
  function watch(games, chat, game, over) {
    const count = ++game.count
    const check = () => {
      if (games.get(chat) !== game || game.count !== count) return
      // Their number is here already, and the bot is only busy with something else.
      if (game.isHeard) return later(check, HEARD_MS)?.unref?.()
      over()
    }
    later(check, DUEL_TURN_MS)?.unref?.()
  }
  /** Someone who walks away loses, so nobody can dodge a defeat by going quiet. */
  const watchDuel = (chat, duel) => watch(duels, chat, duel, () => {
    const loser = duel.players[duel.turn], winner = duel.players[1 - duel.turn]
    announce(chat, `${LINES.pokeAsleep(loser.name)}. ${endDuel(chat, winner, loser)}`)
  })
  function playDuel(chat, duel, index) {
    const act = duelScreen(duel).options[index][1], player = duel.players[duel.turn], other = duel.players[1 - duel.turn], log = []
    if (act.choose || act.back) { duel.swapping = Boolean(act.choose); return { text: duelScreen(duel).text } }
    duel.swapping = false
    if (act.swap !== undefined) {
      player.at = act.swap
      player.side = freshSide()
      log.push(`${player.name} sent out *${name(player.mons[player.at])}*`)
    } else useMove(data, duelSide(player), duelSide(other), data.move(act.move), random, log)
    endTurn(data, duelSide(player), duelSide(other), log)
    // Whoever just moved is checked last, so a move that hurts both still wins.
    for (const [side, rival] of [[other, player], [player, other]]) {
      if (isAlive(side.mons[side.at])) continue
      log.push(`*${side.name}'s ${name(side.mons[side.at])} fainted*`)
      const next = side.mons.findIndex(isAlive)
      if (next < 0) return { text: ['⚔️ *BATTLE*', ...log.slice(-LOG_LINES), '', endDuel(chat, rival, side)].join('\n') }
      side.at = next
      side.side = freshSide()
      log.push(`${side.name} sent out *${name(side.mons[next])}*`)
    }
    duel.turn = 1 - duel.turn
    watchDuel(chat, duel)
    return { text: duelScreen(duel, log).text }
  }

  // ---- trades between friends: both pick, then both say yes

  function tradeScreen(chat, trade, note = '') {
    const { players, step } = trade, player = players[step % 2], p = journeyOf(player.ids)
    const offer = ({ ids, name: who, pick }) => {
      const mon = pick && journeyOf(ids).party.find(({ uid }) => uid === pick)
      return `${who} gives: ${mon ? `*${name(mon)}* lv ${mon.level}` : '...'}`
    }
    const options = step < 2
      ? [...p.party.map(mon => [`${name(mon)} lv ${mon.level}`, { pick: mon }]), ['cancel', { cancel: true }]]
      : [['yes, trade', { yes: true }], ['no', { cancel: true }]]
    const text = ['🔁 *TRADE*', ...(note ? [note] : []), ...players.map(offer), '', step < 2 ? `*${player.name}*, who do you give?` : `*${player.name}*, deal?`, numbered({ options, rows: step < 2 })].join('\n')
    return { options, text }
  }
  const watchTrade = (chat, trade) => watch(trades, chat, trade, () => {
    trades.delete(chat)
    announce(chat, `${LINES.pokeAsleep(trade.players[trade.step % 2].name)}. ${LINES.pokeTradeOff}`)
  })
  async function playTrade(chat, trade, index) {
    const act = tradeScreen(chat, trade).options[index][1], player = trade.players[trade.step % 2], other = trade.players[1 - trade.step % 2]
    if (act.cancel) { trades.delete(chat); return { text: `🔁 ${LINES.pokeTradeOff}` } }
    if (act.pick) {
      const most = highest(journeyOf(other.ids))
      if (act.pick.level > most) return { text: tradeScreen(chat, trade, LINES.pokeTooStrong(other.name, most)).text }
      player.pick = act.pick.uid
    }
    if (trade.step < 3) { trade.step++; watchTrade(chat, trade); return { text: tradeScreen(chat, trade).text } }

    const saves = trade.players.map(({ ids }) => journeyOf(ids))
    const spots = trade.players.map(({ pick }, side) => saves[side].party.findIndex(({ uid }) => uid === pick))
    const isFree = () => saves.every(({ battle, pending }, side) => spots[side] >= 0 && !battle && !pending.some(({ move }) => move))
    // Some evolve when they are traded. What they become has to be here before anything changes hands, or one of them could get lost halfway.
    if (isFree()) await data.need('species', spots.flatMap((spot, side) => data.species(saves[side].party[spot].id).trades ?? []))
    if (trades.get(chat) !== trade) return null
    trades.delete(chat)
    // Their own journeys went on meanwhile, so both have to be free, with the ones they promised still there.
    if (!isFree()) return { text: `🔁 ${LINES.pokeTradeGone}` }
    const [first, second] = spots.map((spot, side) => saves[side].party[spot])
    const news = []
    for (const [side, mon] of [[0, second], [1, first]]) {
      const { trades: into } = data.species(mon.id), before = name(mon)
      if (into) {
        const missing = maxHp(data, mon) - mon.hp
        mon.id = into
        mon.hp = mon.hp && Math.max(1, maxHp(data, mon) - missing)
      }
      saves[side].party[spots[side]] = mon
      if (!saves[side].caught.includes(mon.id)) saves[side].caught.push(mon.id)
      saves[side].mode = 'place'
      news.push(`${trade.players[side].name} got *${before}* lv ${mon.level}`, ...(into ? [`✨ *and it evolved into ${name(mon)}!*`] : []))
    }
    store.save()
    for (const { ids, name: who } of trade.players) mark(chat, ids, who, 'pokeTrades')
    return { text: ['🔁 *TRADED*', ...news].join('\n') }
  }

  /** What a number from this person would be for: a fight or a trade with a friend before their own journey. Null when they have nothing open. */
  function gameFor(chat, sender) {
    const duel = gameOf(duels, chat, sender), trade = gameOf(trades, chat, sender)
    if (duel) return isTurnOf(duel, duel.turn, sender) ? { game: duel, count: duelScreen(duel).options.length, play: index => playDuel(chat, duel, index) } : null
    if (trade) return isTurnOf(trade, trade.step % 2, sender) ? { game: trade, count: tradeScreen(chat, trade).options.length, play: index => playTrade(chat, trade, index) } : null
    // Their own journey only goes on in private.
    const p = isGroupChat(chat) ? null : journeyOf(sender)
    if (!p?.open || now() - p.open >= ACTIVE_MS) return null
    // Right after an update or a restored backup, what the screen needs has to be fetched first. Until then every number could be on it.
    let count = 9
    try { count = screen(p).options.length } catch { /* `play` finds out. */ }
    return { game: p, count, play: index => playJourney(p, index) }
  }
  async function playJourney(p, index) {
    p.visited ??= visitedBefore(p)
    await ready(p)
    mend(p)
    const option = screen(p).options[index]
    if (!option) return null
    const log = await option[1]() ?? []
    p.open = now()
    store.save()
    await ready(p)
    warm(p)
    return draw(p, log)
  }
  /** Saves that got stuck in a fight nobody could fight, before that was impossible. */
  function mend(p) {
    if (p.battle && !p.party[p.battle.me]) p.battle = null
    if (!p.battle && ['battle', 'swap', 'switch'].includes(p.mode)) p.mode = 'place'
  }

  return {
    /** Whether a plain message is a number for a screen this person has open. Returns which one, for `play`, or null. */
    isInput(chat, sender, text) {
      const number = Number(/^\s*([1-9])\s*$/.exec(text)?.[1] ?? 0), found = number ? gameFor(chat, sender) : null
      return found && number <= found.count ? { game: found.game, page: shown.get(found.game), isJourney: !found.game.players } : null
    },
    /** The number is going to be played, so the clock of a fight doesn't run out over it. */
    hear({ game }) { if (game.players) game.isHeard = true },
    /** Plays a number. Returns the next screen, or null when the one it was typed for is gone by now. */
    async play(chat, sender, text, input = this.isInput(chat, sender, text)) {
      if (!input) return null
      const { game } = input, found = gameFor(chat, sender), index = Number(text.trim()) - 1
      if (game.players) game.isHeard = false
      if (found?.game !== game || shown.get(game) !== input.page || index >= found.count) return null
      turnPage(game)
      return found.play(index)
    },
    /** Starts, or goes on where someone left off. */
    async open(chat, sender, who, mode) {
      // As long as there's a fight or a trade with a friend, numbers are for that one.
      const duel = gameOf(duels, chat, sender), trade = gameOf(trades, chat, sender)
      if (duel) return { text: duelScreen(duel, [LINES.pokeFirst]).text }
      if (trade) return { text: tradeScreen(chat, trade, LINES.pokeFirst).text }
      await ready(journeyOf(sender))
      const p = this.home(sender, who, isGroupChat(chat) ? chat : null)
      p.group ??= await findGroup(p.ids).catch(() => null)
      p.open = now()
      mend(p)
      if (!p.battle && p.party.length) p.mode = mode === 'team' && !p.pending.some(({ move }) => move) ? 'team' : 'place'
      p.visited ??= visitedBefore(p)
      turnPage(p)
      store.save()
      await ready(p)
      warm(p)
      return draw(p)
    },
    /** Someone's journey, made when there is none yet, with the group they play from. */
    home(sender, who, group = null) {
      const p = journeyOf(sender) ?? ((saves[JOURNEYS] ??= {})[personOf(sender)] = { name: '', place: 'home', home: 'home', money: 2000, items: { ball: 5, potion: 2 }, party: [], box: [], caught: [], beaten: [], pending: [], battle: null, mode: 'start', runs: 0, group: null })
      p.name = cleanName(who)
      p.ids = [...new Set([...p.ids ?? [], ...sender])]
      if (group) p.group = group
      store.save()
      return p
    },
    /** Whether someone has a journey, so they may play it in private. */
    isKnown: ids => Boolean(journeyOf(ids)),
    /** The group where someone's big moments are told. */
    groupOf: ids => journeyOf(ids)?.group ?? null,
    close(chat, sender) {
      const p = journeyOf(sender)
      if (p) { p.open = 0; store.save() }
    },
    hasTeam: (chat, ids) => Boolean(journeyOf(ids)?.party.length),
    /** Deletes a journey. Whatever was going on with a friend ends with it, and what's returned says so. */
    reset(chat, sender) {
      const over = this.giveUp(chat, sender)
      for (const people of Object.values(saves)) for (const [key, { ids }] of Object.entries(people)) if (isSame(ids, sender)) delete people[key]
      store.save()
      return over
    },
    /** What someone has done in all their journeys together: the most badges in one, and every kind they ever caught. */
    progress(ids) {
      const journeys = Object.keys(saves).map(chat => saveIn(chat, ids)).filter(Boolean)
      return { badges: Math.max(0, ...journeys.map(badgesOf)), dex: new Set(journeys.flatMap(({ caught }) => caught)).size }
    },
    /** The ids of everyone with a journey, in every group. */
    players: () => Object.values(saves).flatMap(chat => Object.values(chat)).map(({ ids }) => ids),
    /** Everyone who plays from this group, or everyone without one, best first. */
    ranking: chat => Object.values(saves[JOURNEYS] ?? {}).filter(({ party, group }) => party.length && (!chat || group === chat))
      .map(({ name: who, ids, party, box, caught, beaten }) => ({ name: who, ids, badges: BADGES.filter(key => beaten.includes(key)).length, caught: caught.length, level: Math.max(...[...party, ...box].map(({ level }) => level)) }))
      .sort((a, b) => b.badges - a.badges || b.level - a.level || b.caught - a.caught),

    isBusy: chat => duels.has(chat) || trades.has(chat),
    /** Asks someone for a fight or a trade. It takes the place of what they were asked before. */
    invite(chat, from, to, who, kind = 'battle') {
      invites = [...invites.filter(each => now() - each.at <= INVITE_MS && !(each.chat === chat && isSame(each.to, to))), { chat, kind, from, to, name: cleanName(who), at: now() }]
    },
    /** Begins the fight or the trade someone was invited to. Teams are copies at one level, so it's about the team and saves stay as they are. */
    async accept(chat, sender, who) {
      const invite = invites.find(each => each.chat === chat && now() - each.at <= INVITE_MS && isSame(each.to, sender))
      if (!invite || !this.hasTeam(chat, invite.from) || !this.hasTeam(chat, sender)) return null
      // What has to wait for something else doesn't use up the invitation.
      if (this.isBusy(chat)) return { text: LINES.pokeBusy }
      const sides = [{ ids: invite.from, name: invite.name }, { ids: sender, name: cleanName(who) }]
      if (invite.kind === 'trade') {
        // A fight or a move that still has to be learned belongs to one of the team, so that comes first.
        const tied = sides.find(({ ids }) => { const p = journeyOf(ids); return p.battle || p.pending.some(({ move }) => move) })
        if (tied) return { text: LINES.pokeTied(tied.name) }
      }
      for (const { ids } of sides) await ready(journeyOf(ids))
      invites = invites.filter(each => each !== invite)
      if (invite.kind === 'trade') {
        const trade = { players: sides, step: 0, count: 0 }
        trades.set(chat, trade)
        watchTrade(chat, trade)
        return { text: tradeScreen(chat, trade).text }
      }
      const players = sides.map(side => {
        const mons = journeyOf(side.ids).party.map(mon => ({ ...mon, level: DUEL_LEVEL, moves: [...mon.moves] }))
        mons.forEach(heal)
        return { ...side, mons, at: 0, side: freshSide() }
      })
      const duel = { players, turn: speedOf(data, duelSide(players[0])) >= speedOf(data, duelSide(players[1])) ? 0 : 1, count: 0 }
      duels.set(chat, duel)
      watchDuel(chat, duel)
      return { text: duelScreen(duel, [`everyone fights at level ${DUEL_LEVEL}. the faster one starts`]).text }
    },
    giveUp(chat, sender) {
      const duel = gameOf(duels, chat, sender)
      if (gameOf(trades, chat, sender)) { trades.delete(chat); return LINES.pokeTradeOff }
      if (!duel) return ''
      const loser = duel.players.find(({ ids }) => isSame(ids, sender))
      return endDuel(chat, duel.players.find(player => player !== loser), loser)
    }
  }
}

/** /poke and what comes after it. `chat.show` puts a screen in the chat. The journey is played in private, fights and trades with friends in a group. */
export function pokeCommands({ request, args, chatId, send, say, chat, poke }) {
  const { sender, targets = [], name = '' } = request
  return {
    async poke() {
      // Numbers typed on the bot's own phone look like its own messages, so nobody could play from there.
      if (sender.some(id => chat.me?.includes(id))) return say(LINES.ownNumber)
      const word = args.replace(/@\S+/g, ' ').trim().toLowerCase()
      const show = view => chat.show(view)
      try {
        if (word === 'help') return await say(LINES.pokeHelp)
        if (word === 'rank') {
          const ranking = poke.ranking(chat.isGroup ? chatId : null).slice(0, 5)
          return await say(ranking.length ? [chat.isGroup ? LINES.pokeRank : LINES.pokeRankAll, ...ranking.map(({ name: who, badges, caught, level }, index) => `${index + 1}. ${who}: ${badges} ${badges === 1 ? 'badge' : 'badges'}, ${caught} caught, best lv ${level}`)].join('\n') : LINES.pokeNobody)
        }
        if (/^(?:battle|trade|accept)$/.test(word) && !chat.isGroup) return await say(LINES.pokeFriendsInGroup)
        if (word === 'battle' || word === 'trade') {
          const group = await chat.group(), other = targets.length && group.people.find(ids => ids.includes(targets[0]))
          if (!other) return await say(LINES.pokeWithHow(word))
          if (other.some(id => sender.includes(id))) return await say(LINES.pokeSelf(word))
          if (poke.isBusy(chatId)) return await say(LINES.pokeBusy)
          if (!poke.hasTeam(chatId, sender)) return await say(LINES.pokeNoTeam)
          if (!poke.hasTeam(chatId, other)) return await say(LINES.pokeTheyNoTeam)
          poke.invite(chatId, sender, other, name, word)
          return await send({ text: LINES.pokeInvite(tag(other[0]), cleanName(name), word), mentions: [other[0]] })
        }
        if (word === 'accept') {
          const view = await poke.accept(chatId, sender, name)
          return await (view ? show(view) : say(LINES.pokeNoInvite))
        }
        if (/^(?:quit|stop|close|leave)$/.test(word)) {
          const over = poke.giveUp(chatId, sender)
          if (!over) poke.close(chatId, sender)
          return await say(over || LINES.pokeClosed)
        }
        if (word && !['team', 'start', 'reset', 'reset yes'].includes(word)) return await say(LINES.pokeHelp)
        // In a group it only remembers where to tell the big moments, and points to the private chat.
        if (chat.isGroup) {
          poke.home(sender, name, chatId)
          const number = chat.me?.find(id => id.endsWith('@s.whatsapp.net'))?.split(/[:@]/)[0]
          return await say(LINES.pokeInDm(number ? `https://wa.me/${number}?text=%2Fpoke` : ''))
        }
        if (word === 'reset yes') return await say([poke.reset(chatId, sender), LINES.pokeReset].filter(Boolean).join('\n'))
        if (word === 'reset') return await say(LINES.pokeResetSure)
        await show(await poke.open(chatId, sender, name, word))
      } catch (error) {
        console.error('Poke failed:', error.message)
        await say(error.isLoading ? LINES.pokeLoading : LINES.pokeOffline)
      }
    }
  }
}
