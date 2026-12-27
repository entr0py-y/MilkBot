import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { DATA_DIR } from './config.js'
import { openStore } from './store.js'

const API = 'https://pokeapi.co/api/v2/'
const SPRITES = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-iii/firered-leafgreen/'
const GAME = 'firered-leafgreen', VERSION = 'firered', GENERATION = 3, LAST_SPECIES = 151
const AT_ONCE = 6, TRIES = 3
/** Nobody waits longer than this for a screen, and neither does the rest of the chat. */
const PATIENCE = 8000
/** Goes up when species are stored with something new, so they are fetched again. */
const FACTS = 2
const SHORT = { hp: 'hp', attack: 'atk', defense: 'def', 'special-attack': 'spa', 'special-defense': 'spd', speed: 'spe', accuracy: 'acc', evasion: 'eva' }

const idOf = ({ url }) => Number(url.match(/(\d+)\/$/)[1])
const english = names => names.find(({ language }) => language.name === 'en')?.name
const generation = ({ name }) => ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix'].indexOf(name.split('-')[1]) + 1
/** Types and matchups changed over the years. An old entry says up to which generation it was true. */
const asBefore = (past = [], now, read) => {
  const [entry] = past.filter(({ generation: until }) => generation(until) >= GENERATION).sort((a, b) => generation(a.generation) - generation(b.generation))
  return entry ? read(entry) : now
}

/**
 * Names, numbers and pictures from PokéAPI, a free public database. Each thing is fetched once and then kept on this device,
 * so none of it has to be in this repo and the game runs without waiting.
 */
export function createPokedata({ dir = path.join(DATA_DIR, 'poke'), get = fetch, retryAfter = 700, patience = PATIENCE } = {}) {
  mkdirSync(dir, { recursive: true })
  const { data, save } = openStore(path.join(dir, 'facts.json'))
  for (const part of ['species', 'moves', 'types', 'places']) data[part] ??= {}
  if (data.version !== FACTS) { data.species = {}; data.version = FACTS }
  const loading = new Map()

  let running = 0
  const line = []
  /** A few requests at a time. The limit is on requests, not on what they're for: one species waits for its moves, and those have to get through. */
  async function ask(what) {
    if (running >= AT_ONCE) await new Promise(resolve => line.push(resolve))
    running++
    try {
      for (let left = TRIES; ; left--) {
        try {
          // Its address ends in a slash. Without one it's cached separately, which helps when one of the copies is broken.
          const response = await get(`${API}${what}${left % 2 ? '/' : ''}`, { signal: AbortSignal.timeout(15_000) })
          if (!response.ok) throw new Error(`PokéAPI answered ${response.status} for ${what}`)
          const found = await response.json()
          // Now and then it says everything is fine and sends an error message anyway.
          if (found.status && found.message) throw new Error(`PokéAPI had a hiccup with ${what}`)
          return found
        } catch (error) {
          if (left <= 1) throw error
          await new Promise(resolve => setTimeout(resolve, retryAfter))
        }
      }
    } finally {
      running--
      line.shift()?.()
    }
  }

  const loaders = {
    async types(name) {
      const found = await ask(`type/${name}`)
      const relations = asBefore(found.past_damage_relations, found.damage_relations, entry => entry.damage_relations)
      const names = list => list.map(({ name }) => name)
      return { name, double: names(relations.double_damage_to), half: names(relations.half_damage_to), none: names(relations.no_damage_to) }
    },
    async moves(id) {
      const move = await ask(`move/${id}`), meta = move.meta ?? {}
      const onSelf = move.damage_class.name === 'status' ? /^user/.test(move.target.name) : meta.category?.name === 'damage-raise'
      await need('types', [move.type.name])
      return {
        id, name: english(move.names) ?? move.name, type: move.type.name, kind: move.damage_class.name, power: move.power ?? 0, accuracy: move.accuracy, priority: move.priority,
        stats: move.stat_changes.map(({ stat, change }) => [SHORT[stat.name], change]), statChance: meta.stat_chance || 100, onSelf,
        ailment: meta.ailment?.name ?? 'none', ailmentChance: meta.ailment_chance || 100, drain: meta.drain ?? 0, healing: meta.healing ?? 0,
        hits: [meta.min_hits ?? 1, meta.max_hits ?? 1], crit: meta.crit_rate ?? 0, flinch: meta.flinch_chance ?? 0
      }
    },
    async species(id) {
      const [body, kind] = await Promise.all([ask(`pokemon/${id}`), ask(`pokemon-species/${id}`)])
      const { chain } = await ask(`evolution-chain/${idOf(kind.evolution_chain)}`)
      const find = node => idOf(node.species) === id ? node : node.evolves_to.map(find).find(Boolean)
      const after = find(chain)?.evolves_to ?? []
      // Some only change when they are traded. Ones that need an item for it came later.
      const traded = after.find(node => idOf(node.species) <= LAST_SPECIES && node.evolution_details.some(how => how.trigger.name === 'trade' && !how.held_item))
      const next = after.flatMap(node => node.evolution_details.filter(how => how.trigger.name === 'level-up' && how.min_level).map(how => ({ to: idOf(node.species), level: how.min_level })))
        .find(({ to }) => to <= LAST_SPECIES)
      const learns = body.moves.flatMap(({ move, version_group_details: details }) => details
        .filter(({ version_group: group, move_learn_method: how }) => group.name === GAME && how.name === 'level-up').map(({ level_learned_at: level }) => [level, idOf(move)])).sort((a, b) => a[0] - b[0])
      const types = asBefore(body.past_types, body.types, entry => entry.types).map(({ type }) => type.name)
      await Promise.all([need('types', types), need('moves', learns.map(([, move]) => move))])
      return {
        id, name: (english(kind.names) ?? body.name).replace('♀', ' F').replace('♂', ' M'), types, stats: Object.fromEntries(body.stats.map(({ stat, base_stat: value }) => [SHORT[stat.name], value])),
        exp: body.base_experience ?? 60, rate: kind.capture_rate, growth: kind.growth_rate.name, learns, evolves: next ?? null, trades: traded ? idOf(traded.species) : null
      }
    },
    /** `key` is "location" or "location/area". An area says what lives there. */
    async places(key) {
      const [location, area] = String(key).split('/')
      const [place, wild] = await Promise.all([ask(`location/${location}`), area ? ask(`location-area/${area}`) : null])
      const living = how => (wild?.pokemon_encounters ?? []).flatMap(({ pokemon, version_details: details }) => details.filter(({ version }) => version.name === VERSION)
        .flatMap(({ encounter_details: slots }) => slots.filter(({ method }) => method.name === how).map(({ chance, min_level: min, max_level: max }) => ({ id: idOf(pokemon), chance, min, max }))))
      const walking = living('walk')
      return { name: english(place.names) ?? place.name, wild: walking.length ? walking : living('surf') }
    }
  }

  /** Makes sure these are here. Asking twice at the same time only fetches once. */
  async function need(part, keys) {
    const missing = [...new Set(keys)].filter(key => !data[part][key])
    const work = missing.map(key => {
      const name = `${part} ${key}`
      if (!loading.has(name)) loading.set(name, loaders[part](key).then(found => { data[part][key] = found }).finally(() => loading.delete(name)))
      return loading.get(name)
    })
    // Whatever did arrive is kept, so a second try only fetches the rest.
    const results = await Promise.allSettled(work)
    if (missing.length) save()
    for (const { reason } of results) if (reason) throw reason
  }

  /** Like `need`, for someone who is waiting. What takes longer goes on loading, so it's here the next time. */
  async function needSoon(part, keys) {
    if (keys.every(key => data[part][key])) return
    let timer
    const late = new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error('This takes too long to load.'), { isLoading: true })), patience) })
    try { await Promise.race([need(part, keys), late]) } finally { clearTimeout(timer) }
  }

  return {
    need: needSoon,
    /** For what nobody waits for yet. */
    ahead: need,
    has: (part, key) => Boolean(data[part][key]),
    species: id => data.species[id],
    move: id => data.moves[id],
    place: key => data.places[key],
    /** How well a move type works on someone with these types. */
    effect: (type, types) => types.reduce((all, against) => all * (data.types[type]?.none.includes(against) ? 0 : data.types[type]?.double.includes(against) ? 2 : data.types[type]?.half.includes(against) ? 0.5 : 1), 1),
    /** The little picture from the old games, or null when it can't be had. */
    async sprite(id) {
      const file = path.join(dir, `${id}.png`)
      if (existsSync(file)) return readFileSync(file)
      try {
        const response = await get(`${SPRITES}${id}.png`, { signal: AbortSignal.timeout(6000) })
        const picture = response.ok ? Buffer.from(await response.arrayBuffer()) : null
        if (!picture || picture.length > 100_000) return null
        writeFileSync(file, picture)
        return picture
      } catch {
        return null
      }
    }
  }
}
