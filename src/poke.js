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
const DUEL_LEVEL = 20
const DUEL_PRIZE = 30
const BADGE_PRIZE = 100
const TEAM = 6
const BOX_SHOWN = 8
const HEAL = 20
const FLY_FROM = 3
const PRICES = { ball: 200, potion: 300 }
const LOG_LINES = 9

const bar = (hp, most) => { const full = hp ? Math.max(1, Math.round(hp / most * 8)) : 0; return '█'.repeat(full) + '░'.repeat(8 - full) }
const STATUS = { poison: ' psn', burn: ' brn', paralysis: ' par', sleep: ' slp', freeze: ' frz' }
const cleanName = name => (name ?? '').replace(/[*_~`]/g, '').trim() || 'trainer'

/**
 * A journey per person and group, played by texting the number of an option.
 * Every screen is worked out from the save alone, so a restart in the middle of a fight changes nothing.
 * `later(act, ms)` runs a timer, and `announce(chat, text)` says something nobody asked for right now.
 */
export function createPoke({ data, store, coins, random = randomInt, now = Date.now, later = setTimeout, announce = () => {}, picture = teamPicture, today = () => '', mark = () => {} }) {
  const saves = store.data
  const duels = new Map(), trades = new Map(), invites = new Map()

  const saveOf = (chat, person) => saves[chat]?.[person]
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
    await Promise.all([data.need('places', near.map(key => WORLD[key].at)), data.need('species', [...STARTERS, ...mons.map(({ id }) => id)])])
  }
  /** Who could turn up next, fetched while the player is still reading. */
  function warm(p) {
    const near = [p.place, ...WORLD[p.place].to]
    const wild = near.flatMap(key => data.place(WORLD[key].at)?.wild ?? []).map(({ id }) => id)
    const teams = p.starter ? [...p.place === 'home' ? ['rival1'] : [], ...near.flatMap(key => WORLD[key].trainers ?? [])].flatMap(key => teamOf(p, key)).map(([id]) => id) : []
    data.need('species', [...wild, ...teams]).catch(error => console.error('Could not load ahead:', error.message))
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
    if (reached.length && evolves && mon.level >= evolves.level) p.pending.push({ uid: mon.uid, evolve: evolves.to })
  }
  function learn(p, mon, move, log) {
    if (mon.moves.includes(move)) return
    if (mon.moves.length < 4) { mon.moves.push(move); log.push(`${name(mon)} learned *${data.move(move).name}*`) }
    else p.pending.push({ uid: mon.uid, move })
  }

  /** After a fight: evolutions happen by themselves, and a fifth move needs a decision. */
  async function settle(p, log) {
    for (const each of p.pending.filter(({ evolve }) => evolve)) {
      const mon = p.party.find(({ uid }) => uid === each.uid)
      if (!mon) continue
      await data.need('species', [each.evolve])
      const before = name(mon), missing = maxHp(data, mon) - mon.hp
      mon.id = each.evolve
      mon.hp = Math.max(1, maxHp(data, mon) - missing)
      if (!p.caught.includes(mon.id)) p.caught.push(mon.id)
      log.push(`✨ *${before} evolved into ${name(mon)}!*`)
      for (const [, move] of data.species(mon.id).learns.filter(([at]) => at === mon.level)) learn(p, mon, move, log)
    }
    p.pending = p.pending.filter(({ move, uid }) => move && p.party.some(mon => mon.uid === uid))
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
        const { paid } = coins.earn(p.chat, p.ids, BADGE_PRIZE, today())
        log.push(LINES.pokeBadge(badgesOf(p), BADGES.length, paid))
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
    const lost = Math.floor(p.money * 0.2)
    p.money -= lost
    p.place = p.home
    p.pending = p.pending.filter(({ move }) => move)
    p.party.forEach(heal)
    log.push(LINES.pokeBlackout(lost))
    await finishBattle(p, log)
  }

  /** One turn: what the player does, what the foe does, and who is still standing. */
  async function turn(p, act) {
    const log = [], { battle } = p
    const [me, foe] = sides(p)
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
          if (!p.caught.includes(foe.mon.id)) p.caught.push(foe.mon.id)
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
          ...(battle.trainer ? [] : [['run', () => turn(p, { run: true })]])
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

    const [wanted] = p.pending
    if (wanted) {
      const mon = p.party.find(({ uid }) => uid === wanted.uid), move = data.move(wanted.move)
      const drop = () => { p.pending.shift(); return [] }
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
      const shown = p.box.slice(-BOX_SHOWN)
      return {
        text: [p.party.length < TEAM ? 'who joins the team?' : `who joins? ${name(p.party.at(-1))} goes in the box instead`],
        options: [...shown.map(mon => [`${name(mon)} lv ${mon.level}`, () => {
          p.box = p.box.filter(other => other !== mon)
          const out = p.party.length < TEAM ? null : p.party.pop()
          if (out) { heal(out); p.box.push(out) }
          p.party.push(mon)
          p.mode = 'place'
          return [`${name(mon)} joined the team${out ? `, ${name(out)} is in the box` : ''}`]
        }]), back], rows: true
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
    const hint = !gymOpen ? ['the gym here is closed. come back with 7 badges'] : locked ? [here.gym === WORLD[locked].needs ? 'the road ahead opens once you beat the gym' : `the way to ${placeName(locked)} is closed for now`] : []
    return {
      text: [`📍 *${placeName(p.place)}*`, `${name(p.party[Math.max(0, lead(p))])} goes first. ${badges ? `🏅 ${badges}, ` : ''}$${p.money}, ${items.join(', ')}`, ...hint],
      options: [
        ...(here.town ? [['heal everyone', () => { p.party.forEach(heal); p.home = p.place; return ['everyone is healthy again'] }]] : [[here.cave ? 'look around' : 'search the grass', () => meetWild(p)]]),
        ...(next ? [[here.gym && !next.startsWith('rival') ? `gym: ${TRAINERS[next].who}` : `fight ${TRAINERS[next].who}`, () => meetTrainer(p, next)]] : []),
        ...here.to.filter(open).map(to => [`go to ${placeName(to)}`, () => arrive(p, to)]),
        ...(here.shop ? [['shop', go({ p, to: 'shop' })]] : []),
        ['team', go({ p, to: 'team' })],
        ...(here.town && p.place !== 'home' && badges >= FLY_FROM ? [['fly', go({ p, to: 'fly' })]] : []),
        ...(p.party.some(mon => mon.hp < maxHp(data, mon)) && !here.town ? [['bag', go({ p, to: 'bag' })]] : []),
        ...(here.town && p.box.length ? [['box', go({ p, to: 'box' })]] : [])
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

  const duelOf = (chat, person) => { const duel = duels.get(chat); return duel?.players.some(player => player.person === person) ? duel : null }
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
    const { paid } = coins.earn(chat, winner.ids, DUEL_PRIZE, today())
    return LINES.pokeWon(winner.name, loser.name, paid)
  }
  /** Someone who walks away loses, so nobody can dodge a defeat by going quiet. */
  function watch(chat, duel) {
    const count = ++duel.count
    later(() => {
      if (duels.get(chat) !== duel || duel.count !== count) return
      const loser = duel.players[duel.turn], winner = duel.players[1 - duel.turn]
      announce(chat, `${LINES.pokeAsleep(loser.name)} ${endDuel(chat, winner, loser)}`)
    }, DUEL_TURN_MS)?.unref?.()
  }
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
    watch(chat, duel)
    return { text: duelScreen(duel, log).text }
  }

  // ---- trades between friends: both pick, then both say yes

  const tradeOf = (chat, person) => { const trade = trades.get(chat); return trade?.players.some(player => player.person === person) ? trade : null }
  function tradeScreen(chat, trade, note = '') {
    const { players, step } = trade, player = players[step % 2], p = saveOf(chat, player.person)
    const offer = ({ person, name: who, pick }) => {
      const mon = pick && saveOf(chat, person).party.find(({ uid }) => uid === pick)
      return `${who} gives: ${mon ? `*${name(mon)}* lv ${mon.level}` : '...'}`
    }
    const options = step < 2
      ? [...p.party.map(mon => [`${name(mon)} lv ${mon.level}`, { pick: mon }]), ['cancel', { cancel: true }]]
      : [['yes, trade', { yes: true }], ['no', { cancel: true }]]
    const text = ['🔁 *TRADE*', ...(note ? [note] : []), ...players.map(offer), '', step < 2 ? `*${player.name}*, who do you give?` : `*${player.name}*, deal?`, numbered({ options, rows: step < 2 })].join('\n')
    return { options, text }
  }
  function watchTrade(chat, trade) {
    const count = ++trade.count
    later(() => {
      if (trades.get(chat) !== trade || trade.count !== count) return
      trades.delete(chat)
      announce(chat, `${LINES.pokeAsleep(trade.players[trade.step % 2].name)} ${LINES.pokeTradeOff}`)
    }, DUEL_TURN_MS)?.unref?.()
  }
  async function playTrade(chat, trade, index) {
    const act = tradeScreen(chat, trade).options[index][1], player = trade.players[trade.step % 2], other = trade.players[1 - trade.step % 2]
    if (act.cancel) { trades.delete(chat); return { text: `🔁 ${LINES.pokeTradeOff}` } }
    if (act.pick) {
      const most = highest(saveOf(chat, other.person))
      if (act.pick.level > most) return { text: tradeScreen(chat, trade, LINES.pokeTooStrong(other.name, most)).text }
      player.pick = act.pick.uid
    }
    trade.step++
    if (trade.step < 4) { watchTrade(chat, trade); return { text: tradeScreen(chat, trade).text } }

    trades.delete(chat)
    const saves = trade.players.map(({ person }) => saveOf(chat, person))
    const spots = trade.players.map(({ pick }, side) => saves[side].party.findIndex(({ uid }) => uid === pick))
    // Their own journeys went on meanwhile, so both have to be free, with the ones they promised still there.
    if (spots.includes(-1) || saves.some(({ battle, pending }) => battle || pending.length)) return { text: `🔁 ${LINES.pokeTradeGone}` }
    const [first, second] = spots.map((spot, side) => saves[side].party[spot])
    const news = []
    for (const [side, mon] of [[0, second], [1, first]]) {
      const { trades: into } = data.species(mon.id), before = name(mon)
      if (into) {
        await data.need('species', [into])
        const missing = maxHp(data, mon) - mon.hp
        mon.id = into
        mon.hp = mon.hp ? Math.max(1, maxHp(data, mon) - missing) : 0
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

  return {
    /** Whether a plain message is a number for a screen this person has open. */
    isInput(chat, sender, text) {
      const person = personOf(sender), number = /^\s*([1-9])\s*$/.exec(text)?.[1]
      if (!number) return false
      const duel = duelOf(chat, person)
      if (duel) return duel.players[duel.turn].person === person && Number(number) <= duelScreen(duel).options.length
      const trade = tradeOf(chat, person)
      if (trade) return trade.players[trade.step % 2].person === person && Number(number) <= tradeScreen(chat, trade).options.length
      const p = saveOf(chat, person)
      return Boolean(p?.open) && now() - p.open < ACTIVE_MS && Number(number) <= screen(p).options.length
    },
    /** Plays a number. Returns the next screen, or null when it's not valid any more. */
    async play(chat, sender, text) {
      const person = personOf(sender), index = Number(text.trim()) - 1, duel = duelOf(chat, person)
      if (duel) return duel.players[duel.turn].person === person && index < duelScreen(duel).options.length ? playDuel(chat, duel, index) : null
      const trade = tradeOf(chat, person)
      if (trade) return trade.players[trade.step % 2].person === person && index < tradeScreen(chat, trade).options.length ? playTrade(chat, trade, index) : null
      const p = saveOf(chat, person)
      if (!p) return null
      p.visited ??= visitedBefore(p)
      await ready(p)
      const option = screen(p).options[index]
      if (!option) return null
      const log = await option[1]()
      p.open = now()
      store.save()
      await ready(p)
      warm(p)
      return draw(p, log)
    },
    /** Starts, or goes on where someone left off. */
    async open(chat, sender, who, mode) {
      const person = personOf(sender)
      await ready(saveOf(chat, person))
      const p = (saves[chat] ??= {})[person] ??= { chat, name: '', place: 'home', home: 'home', money: 2000, items: { ball: 5, potion: 2 }, party: [], box: [], caught: [], beaten: [], pending: [], battle: null, mode: 'start', runs: 0 }
      p.name = cleanName(who)
      p.ids = sender
      p.open = now()
      if (!p.battle && p.party.length) p.mode = mode === 'team' && !p.pending.length ? 'team' : 'place'
      p.visited ??= visitedBefore(p)
      store.save()
      await ready(p)
      warm(p)
      return draw(p)
    },
    close(chat, sender) {
      const p = saveOf(chat, personOf(sender))
      if (p) { p.open = 0; store.save() }
    },
    hasTeam: (chat, person) => Boolean(saveOf(chat, person)?.party.length),
    reset(chat, sender) {
      if (saves[chat]) delete saves[chat][personOf(sender)]
      store.save()
    },
    progress(chat, ids) {
      const p = saveOf(chat, personOf(ids))
      return { badges: p ? badgesOf(p) : 0, dex: p?.caught.length ?? 0 }
    },
    /** Everyone who plays, best first. */
    ranking: chat => Object.values(saves[chat] ?? {}).filter(({ party }) => party.length)
      .map(({ name: who, ids, party, box, caught, beaten }) => ({ name: who, ids, badges: BADGES.filter(key => beaten.includes(key)).length, caught: caught.length, level: Math.max(...[...party, ...box].map(({ level }) => level)) }))
      .sort((a, b) => b.badges - a.badges || b.level - a.level || b.caught - a.caught),

    isBusy: chat => duels.has(chat) || trades.has(chat),
    invite(chat, from, to, who, kind = 'battle') { invites.set(`${chat} ${to}`, { kind, from: personOf(from), ids: from, name: cleanName(who), at: now() }) },
    /** Begins the fight or the trade someone was invited to. Teams are copies at one level, so it's about the team and saves stay as they are. */
    async accept(chat, sender, who) {
      const person = personOf(sender), key = `${chat} ${person}`, invite = invites.get(key)
      invites.delete(key)
      if (!invite || now() - invite.at > INVITE_MS || this.isBusy(chat) || !this.hasTeam(chat, invite.from) || !this.hasTeam(chat, person)) return null
      if (invite.kind === 'trade') {
        const sides = [{ person: invite.from, ids: invite.ids, name: invite.name }, { person, ids: sender, name: cleanName(who) }]
        // A fight or a move that still has to be learned belongs to one of the team, so that comes first.
        const tied = sides.find(side => { const p = saveOf(chat, side.person); return p.battle || p.pending.length })
        if (tied) return { text: LINES.pokeTied(tied.name) }
        for (const side of sides) await ready(saveOf(chat, side.person))
        const trade = { players: sides, step: 0, count: 0 }
        trades.set(chat, trade)
        watchTrade(chat, trade)
        return { text: tradeScreen(chat, trade).text }
      }
      const player = async (id, ids, called) => {
        const p = saveOf(chat, id)
        await ready(p)
        const mons = p.party.map(mon => ({ ...mon, level: DUEL_LEVEL, moves: [...mon.moves] }))
        mons.forEach(heal)
        return { person: id, ids, name: called, mons, at: 0, side: freshSide() }
      }
      const players = [await player(invite.from, invite.ids, invite.name), await player(person, sender, cleanName(who))]
      const duel = { players, turn: speedOf(data, duelSide(players[0])) >= speedOf(data, duelSide(players[1])) ? 0 : 1, count: 0 }
      duels.set(chat, duel)
      watch(chat, duel)
      return { text: duelScreen(duel, [`everyone fights at level ${DUEL_LEVEL}. the faster one starts`]).text }
    },
    giveUp(chat, sender) {
      const person = personOf(sender), duel = duelOf(chat, person)
      if (tradeOf(chat, person)) { trades.delete(chat); return LINES.pokeTradeOff }
      if (!duel) return ''
      const loser = duel.players.find(player => player.person === person)
      return endDuel(chat, duel.players.find(player => player !== loser), loser)
    }
  }
}

/** /poke and what comes after it. `chat.show` puts a screen in the group. */
export function pokeCommands({ request, args, chatId, send, say, chat, poke }) {
  const { sender, targets = [], name = '' } = request
  return {
    async poke() {
      if (!chat.isGroup) return say(LINES.groupsOnly)
      const word = args.replace(/@\S+/g, ' ').trim().toLowerCase()
      const show = view => chat.show(view)
      try {
        if (word === 'help') return await say(LINES.pokeHelp)
        if (word === 'rank') {
          const ranking = poke.ranking(chatId).slice(0, 5)
          return await say(ranking.length ? [LINES.pokeRank, ...ranking.map(({ name: who, badges, caught, level }, index) => `${index + 1}. ${who}: ${badges} ${badges === 1 ? 'badge' : 'badges'}, ${caught} caught, best lv ${level}`)].join('\n') : LINES.pokeNobody)
        }
        if (word === 'battle' || word === 'trade') {
          const group = await chat.group(), other = targets.length && group.people.find(ids => ids.includes(targets[0]))
          if (!other) return await say(LINES.pokeWithHow(word))
          if (other.some(id => sender.includes(id))) return await say(LINES.pokeSelf(word))
          if (poke.isBusy(chatId)) return await say(LINES.pokeBusy)
          if (!poke.hasTeam(chatId, personOf(sender))) return await say(LINES.pokeNoTeam)
          if (!poke.hasTeam(chatId, personOf(other))) return await say(LINES.pokeTheyNoTeam)
          poke.invite(chatId, sender, personOf(other), name, word)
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
        if (word === 'reset yes') { poke.reset(chatId, sender); return await say(LINES.pokeReset) }
        if (word === 'reset') return await say(LINES.pokeResetSure)
        if (word && word !== 'team' && word !== 'start') return await say(LINES.pokeHelp)
        await show(await poke.open(chatId, sender, name, word))
      } catch (error) {
        console.error('Poke failed:', error.message)
        await say(LINES.pokeOffline)
      }
    }
  }
}
