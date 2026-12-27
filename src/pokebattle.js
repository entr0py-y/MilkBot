/** The rules of a fight, close to the third generation: stats, damage, status problems, catching and experience. */

const FIXED = { 49: 20, 82: 40 }
const HALVES = new Set([162]), EXPLODES = new Set([120, 153])
/** Only works as the first thing someone does. Otherwise the other one would flinch forever. */
const FAKE_OUT = 252
const HURT = { poison: 'poisoned', burn: 'burned', paralysis: 'paralyzed', sleep: 'asleep', freeze: 'frozen' }
const STAT = { atk: 'attack', def: 'defense', spa: 'sp. attack', spd: 'sp. defense', spe: 'speed', acc: 'accuracy', eva: 'evasion' }

export const expAt = (growth, n) => Math.max(0, Math.floor({
  slow: 1.25 * n ** 3, fast: 0.8 * n ** 3, 'medium-slow': 1.2 * n ** 3 - 15 * n ** 2 + 100 * n - 140
}[growth] ?? n ** 3))

export function statsOf(data, { id, level, ivs }) {
  const base = data.species(id).stats
  return Object.fromEntries(Object.entries(base).map(([stat, value]) => [stat, Math.floor((2 * value + (ivs[stat] ?? 0)) * level / 100) + (stat === 'hp' ? level + 10 : 5)]))
}
export const maxHp = (data, mon) => statsOf(data, mon).hp

/** Its species has to be loaded already. It knows the last four moves it would have learned by now. */
export function makeMon(data, id, level, random) {
  const { growth, learns } = data.species(id)
  const mon = {
    uid: random(1e9), id, level, exp: expAt(growth, level), ivs: Object.fromEntries(['hp', 'atk', 'def', 'spa', 'spd', 'spe'].map(stat => [stat, random(32)])),
    moves: [...new Set(learns.filter(([at]) => at <= level).map(([, move]) => move))].slice(-4), status: null, nap: 0
  }
  return { ...mon, hp: maxHp(data, mon) }
}

export const freshSide = () => ({ stages: {}, vol: {} })
const boost = (stage = 0) => (2 + Math.max(0, stage)) / (2 + Math.max(0, -stage))
const aim = stage => (3 + Math.max(0, stage)) / (3 + Math.max(0, -stage))
export const speedOf = (data, { mon, stages }) => statsOf(data, mon).spe * boost(stages.spe) * (mon.status === 'paralysis' ? 0.25 : 1)

function damageOf(data, attacker, defender, move, random, critical) {
  const a = statsOf(data, attacker.mon), d = statsOf(data, defender.mon)
  const [hit, block] = move.kind === 'special' ? ['spa', 'spd'] : ['atk', 'def']
  // A critical hit ignores what would make it weaker.
  const attack = a[hit] * boost(critical ? Math.max(0, attacker.stages[hit] ?? 0) : attacker.stages[hit]) * (attacker.mon.status === 'burn' && hit === 'atk' ? 0.5 : 1)
  const defense = d[block] * boost(critical ? Math.min(0, defender.stages[block] ?? 0) : defender.stages[block])
  const base = Math.floor((2 * attacker.mon.level / 5 + 2) * move.power * attack / defense / 50) + 2
  const own = data.species(attacker.mon.id).types.includes(move.type) ? 1.5 : 1
  return Math.max(1, Math.floor(base * own * data.effect(move.type, data.species(defender.mon.id).types) * (critical ? 2 : 1) * (85 + random(16)) / 100))
}

/** Whether something keeps it from moving. Says what in `log`. */
function isStopped(data, side, random, log) {
  const { mon, vol, label } = side
  if (mon.status === 'freeze') {
    if (random(5)) { log.push(`${label} is frozen solid`); return true }
    mon.status = null
    log.push(`${label} thawed out`)
  }
  if (mon.status === 'sleep') {
    if (--mon.nap > 0) { log.push(`${label} is fast asleep`); return true }
    mon.status = null
    log.push(`${label} woke up`)
  }
  if (vol.flinch) { vol.flinch = false; log.push(`${label} flinched`); return true }
  if (vol.confused) {
    if (--vol.confused <= 0) { vol.confused = 0; log.push(`${label} isn't confused anymore`) }
    else if (random(2)) {
      const hurt = Math.min(mon.hp, damageOf(data, side, side, { kind: 'physical', power: 40, type: '' }, random, false))
      mon.hp -= hurt
      log.push(`${label} is confused and hit itself, -${hurt}`)
      return true
    }
  }
  if (mon.status === 'paralysis' && !random(4)) { log.push(`${label} is paralyzed and can't move`); return true }
  return false
}

function giveAilment(data, side, ailment, random) {
  const { mon, vol } = side, types = data.species(mon.id).types
  if (ailment === 'confusion') { if (vol.confused) return ''; vol.confused = 2 + random(4); return 'confused' }
  if (ailment === 'leech-seed') { if (vol.seeded || types.includes('grass')) return ''; vol.seeded = true; return 'seeded' }
  if (!HURT[ailment] || mon.status) return ''
  if ((ailment === 'poison' && (types.includes('poison') || types.includes('steel'))) || (ailment === 'burn' && types.includes('fire')) || (ailment === 'freeze' && types.includes('ice'))) return ''
  mon.status = ailment
  if (ailment === 'sleep') mon.nap = 2 + random(3)
  return HURT[ailment]
}

/** One side uses a move on the other. Everything that happened goes into `log`, one line per event. */
export function useMove(data, attacker, defender, move, random, log) {
  if (isStopped(data, attacker, random, log)) return
  const says = [`${attacker.label} used *${move.name}*`]
  const finish = () => log.push(says.join('. ')), isFirst = !attacker.vol.acted
  attacker.vol.acted = true
  if (move.id === FAKE_OUT && !isFirst) { says.push('but nothing happened'); return finish() }
  if (EXPLODES.has(move.id)) attacker.mon.hp = 0
  const chance = move.accuracy === null ? 100 : move.accuracy * (move.onSelf ? 1 : aim((attacker.stages.acc ?? 0) - (defender.stages.eva ?? 0)))
  if (random(100) >= chance) { says.push('it missed'); return finish() }

  const effect = data.effect(move.type, data.species(defender.mon.id).types)
  const attacks = move.kind !== 'status'
  let worked = false
  if (attacks || (move.ailment !== 'none' && !move.onSelf)) {
    if (effect === 0) { says.push(`it does nothing to ${defender.label}`); return finish() }
  }
  if (attacks) {
    const [least, most] = move.hits, hits = least + random(most - least + 1)
    let total = 0, critical = false
    for (let i = 0; i < hits && defender.mon.hp > 0; i++) {
      const crit = Boolean(move.power) && random(move.crit ? 8 : 16) === 0
      const damage = Math.min(defender.mon.hp, FIXED[move.id] ?? (HALVES.has(move.id) ? Math.max(1, Math.floor(defender.mon.hp / 2)) : move.power ? damageOf(data, attacker, defender, move, random, crit) : attacker.mon.level))
      defender.mon.hp -= damage
      total += damage
      critical ||= crit
    }
    says[0] += `, -${total}`
    if (hits > 1) says.push(`${hits} hits`)
    if (critical) says.push('critical hit')
    if (move.power && effect !== 1) says.push(effect > 1 ? "it's super effective" : "it's not very effective")
    if (move.drain) {
      const back = Math.trunc(total * move.drain / 100) || Math.sign(move.drain)
      attacker.mon.hp = Math.max(0, Math.min(maxHp(data, attacker.mon), attacker.mon.hp + back))
      says.push(back > 0 ? 'it drained some hp' : 'it got hurt by its own move')
    }
    worked = true
  }
  if (move.healing > 0) {
    const most = maxHp(data, attacker.mon), healed = Math.min(most - attacker.mon.hp, Math.floor(most * move.healing / 100))
    if (healed > 0) { attacker.mon.hp += healed; worked = true; says.push(`+${healed} hp`) }
  }
  const target = move.onSelf ? attacker : defender
  if (move.stats.length && target.mon.hp > 0 && random(100) < (attacks ? move.statChance : 100)) {
    for (const [stat, change] of move.stats) {
      const before = target.stages[stat] ?? 0, after = Math.max(-6, Math.min(6, before + change))
      target.stages[stat] = after
      if (after !== before) { worked = true; says.push(`${target.label}'s ${STAT[stat]} ${change > 0 ? 'rose' : 'fell'}${Math.abs(change) > 1 ? ' a lot' : ''}`) }
    }
  }
  if (move.ailment !== 'none' && defender.mon.hp > 0 && random(100) < (attacks ? move.ailmentChance : 100)) {
    const now = giveAilment(data, defender, move.ailment, random)
    if (now) { worked = true; says.push(`${defender.label} is ${now}`) }
  }
  if (attacks && move.flinch && random(100) < move.flinch) defender.vol.flinch = true
  if (!worked) says.push('but nothing happened')
  finish()
}

/** Poison, burns and seeds at the end of a turn. */
export function endTurn(data, side, other, log) {
  side.vol.flinch = false
  const { mon, vol, label } = side, bite = Math.max(1, Math.floor(maxHp(data, mon) / 8))
  if (mon.hp > 0 && (mon.status === 'poison' || mon.status === 'burn')) {
    const hurt = Math.min(mon.hp, bite)
    mon.hp -= hurt
    log.push(`${label} is hurt by ${mon.status === 'burn' ? 'its burn' : 'poison'}, -${hurt}`)
  }
  if (mon.hp > 0 && vol.seeded && other.mon.hp > 0) {
    const hurt = Math.min(mon.hp, bite)
    mon.hp -= hurt
    other.mon.hp = Math.min(maxHp(data, other.mon), other.mon.hp + hurt)
    log.push(`the seeds took ${hurt} hp from ${label}`)
  }
}

/** Picks a move for the computer: mostly the one that hurts most, sometimes any. */
export function chooseMove(data, attacker, defender, random) {
  const moves = attacker.mon.moves.map(data.move)
  const worth = move => move.kind === 'status' ? 0 : (move.power || 30) * data.effect(move.type, data.species(defender.mon.id).types) * (data.species(attacker.mon.id).types.includes(move.type) ? 1.5 : 1)
  if (random(100) < 35) return moves[random(moves.length)]
  return moves.reduce((best, move) => worth(move) > worth(best) ? move : best)
}

/** The chance out of 100 that a ball works: better when it's weak or can't move, and with every badge. */
export function catchChance(data, mon, badges = 0) {
  const most = maxHp(data, mon)
  const chance = (3 * most - 2 * mon.hp) * data.species(mon.id).rate / (3 * most) * (['sleep', 'freeze'].includes(mon.status) ? 2 : mon.status ? 1.5 : 1) * (1 + badges / 4)
  return Math.min(100, chance / 255 * 100)
}

/** Experience for beating someone. Double the original, because nobody wants to grind by texting. */
export const expFor = (data, { id, level }, isWild) => Math.floor(data.species(id).exp * level / 7 * (isWild ? 2 : 3))

/** Adds experience. Returns the levels it reached, and grows its hp with them. */
export function gainExp(data, mon, amount) {
  const { growth } = data.species(mon.id), reached = []
  mon.exp += amount
  while (mon.level < 100 && mon.exp >= expAt(growth, mon.level + 1)) {
    const before = maxHp(data, mon)
    mon.level++
    mon.hp += maxHp(data, mon) - before
    reached.push(mon.level)
  }
  return reached
}
