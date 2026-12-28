import { randomInt } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { DATA_DIR } from './config.js'
import { createRaces, hintFor } from './race.js'

const ART_URL = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/'
/** How often a round may try another picture when one can't be had. */
const TRIES = 3
const SIZE = 420

// Original 151 Pokémon (id = index + 1).
const GEN1 = [
  'bulbasaur', 'ivysaur', 'venusaur', 'charmander', 'charmeleon', 'charizard', 'squirtle', 'wartortle', 'blastoise', 'caterpie',
  'metapod', 'butterfree', 'weedle', 'kakuna', 'beedrill', 'pidgey', 'pidgeotto', 'pidgeot', 'rattata', 'raticate',
  'spearow', 'fearow', 'ekans', 'arbok', 'pikachu', 'raichu', 'sandshrew', 'sandslash', 'nidoran', 'nidorina',
  'nidoqueen', 'nidoran', 'nidorino', 'nidoking', 'clefairy', 'clefable', 'vulpix', 'ninetales', 'jigglypuff', 'wigglytuff',
  'zubat', 'golbat', 'oddish', 'gloom', 'vileplume', 'paras', 'parasect', 'venonat', 'venomoth', 'diglett',
  'dugtrio', 'meowth', 'persian', 'psyduck', 'golduck', 'mankey', 'primeape', 'growlithe', 'arcanine', 'poliwag',
  'poliwhirl', 'poliwrath', 'abra', 'kadabra', 'alakazam', 'machop', 'machoke', 'machamp', 'bellsprout', 'weepinbell',
  'victreebel', 'tentacool', 'tentacruel', 'geodude', 'graveler', 'golem', 'ponyta', 'rapidash', 'slowpoke', 'slowbro',
  'magnemite', 'magneton', 'farfetchd', 'doduo', 'dodrio', 'seel', 'dewgong', 'grimer', 'muk', 'shellder',
  'cloyster', 'gastly', 'haunter', 'gengar', 'onix', 'drowzee', 'hypno', 'krabby', 'kingler', 'voltorb',
  'electrode', 'exeggcute', 'exeggutor', 'cubone', 'marowak', 'hitmonlee', 'hitmonchan', 'lickitung', 'koffing', 'weezing',
  'rhyhorn', 'rhydon', 'chansey', 'tangela', 'kangaskhan', 'horsea', 'seadra', 'goldeen', 'seaking', 'staryu',
  'starmie', 'mr mime', 'scyther', 'jynx', 'electabuzz', 'magmar', 'pinsir', 'tauros', 'magikarp', 'gyarados',
  'lapras', 'ditto', 'eevee', 'vaporeon', 'jolteon', 'flareon', 'porygon', 'omanyte', 'omastar', 'kabuto',
  'kabutops', 'aerodactyl', 'snorlax', 'articuno', 'zapdos', 'moltres', 'dratini', 'dragonair', 'dragonite', 'mewtwo', 'mew'
]
const KNOWN = new Set(GEN1)
const DISPLAY = name => name === 'mr mime' ? 'Mr. Mime' : name === 'farfetchd' ? "Farfetch'd" : name[0].toUpperCase() + name.slice(1)
const clean = text => String(text ?? '').normalize('NFD').toLowerCase().replace(/['’.]/g, '').replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim()
  .replace(/^(?:(?:its|it is|is it|is that|thats) )?(?:an? |the )?/, '').replace(/^mister /, 'mr ')

function almost(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false
  let start = 0
  while (start < a.length && a[start] === b[start]) start++
  const [rest, other] = [a.slice(start), b.slice(start)]
  return rest.slice(1) === other.slice(1) || rest.slice(1) === other || rest === other.slice(1)
}

const BACKDROP_SVG = (dark = true) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">
  <defs>
    <radialGradient id="g" cx="50%" cy="50%" r="60%">
      <stop offset="0%" stop-color="${dark ? '#fef08a' : '#38bdf8'}"/>
      <stop offset="65%" stop-color="${dark ? '#f59e0b' : '#1d4ed8'}"/>
      <stop offset="100%" stop-color="${dark ? '#b45309' : '#0f172a'}"/>
    </radialGradient>
  </defs>
  <rect width="${SIZE}" height="${SIZE}" rx="28" fill="url(#g)"/>
  <circle cx="210" cy="210" r="165" fill="rgba(255,255,255,0.14)"/>
</svg>`)

/** Turns a transparent Pokémon PNG into a dark silhouette on a yellow "Who's That Pokémon?" card. */
export async function makeSilhouette(art) {
  const sprite = await sharp(art).resize(330, 330, { fit: 'inside' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const { data, info } = sprite
  const solid = Buffer.from(data)
  for (let i = 0; i < solid.length; i += 4) {
    solid[i] = 15; solid[i + 1] = 23; solid[i + 2] = 42
  }
  const shape = await sharp(solid, { raw: info }).png().toBuffer()
  return sharp(BACKDROP_SVG(true)).composite([{ input: shape, gravity: 'center' }]).png().toBuffer()
}

/** Places the full-color Pokémon artwork on a blue reveal card. */
export async function makeReveal(art) {
  const sprite = await sharp(art).resize(330, 330, { fit: 'inside' }).ensureAlpha().png().toBuffer()
  return sharp(BACKDROP_SVG(false)).composite([{ input: sprite, gravity: 'center' }]).png().toBuffer()
}

/** How much of a picture is to be seen in /zoom: at first, and after each time it zooms out. */
const ZOOMS = [0.15, 0.32, 0.6]
/** Close-ups of a Pokémon around the same spot, each showing more than the one before. */
export async function makeCloseUps(art, random = randomInt) {
  const { data, info: { width, height } } = await sharp(art).resize(480, 480, { fit: 'inside' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const side = Math.round(Math.min(width, height) * ZOOMS[0])
  /** How much there is to see around a spot: little when it's next to the Pokémon, or all in one colour. */
  const worth = ({ x, y }) => {
    const seen = []
    for (let row = 0; row < side; row += 4) for (let column = 0; column < side; column += 4) {
      const at = ((y + row) * width + x + column) * 4
      if (data[at + 3] > 200) seen.push(data[at] * 0.3 + data[at + 1] * 0.6 + data[at + 2] * 0.1)
    }
    const mean = seen.reduce((sum, light) => sum + light, 0) / (seen.length || 1), full = seen.length / Math.ceil(side / 4) ** 2
    return full < 0.85 ? full : 1 + seen.reduce((sum, light) => sum + (light - mean) ** 2, 0) / seen.length
  }
  const spot = Array.from({ length: 40 }, () => ({ x: random(width - side + 1), y: random(height - side + 1) })).map(place => ({ ...place, worth: worth(place) })).sort((a, b) => b.worth - a.worth)[0]
  return Promise.all(ZOOMS.map(part => {
    const size = Math.round(Math.min(width, height) * part), inside = (from, most) => Math.min(Math.max(0, Math.round(from + side / 2 - size / 2)), most - size)
    return sharp(data, { raw: { width, height, channels: 4 } }).extract({ left: inside(spot.x, width), top: inside(spot.y, height), width: size, height: size })
      .resize(SIZE, SIZE).flatten({ background: '#fff4d6' }).jpeg({ quality: 85 }).toBuffer()
  }))
}

/** Fetches and caches official Pokémon artwork locally. */
export async function fetchPokemonArt(id, { dir = path.join(DATA_DIR, 'poke', 'art'), get = fetch } = {}) {
  const file = path.join(dir, `${id}.png`)
  if (existsSync(file)) return readFileSync(file)
  const response = await get(`${ART_URL}${id}.png`, { signal: AbortSignal.timeout(10_000) })
  if (!response.ok) throw new Error(`PokéAPI artwork answered ${response.status}`)
  const data = Buffer.from(await response.arrayBuffer())
  if (data.length > 5_000_000) throw new Error('Pokémon artwork is too big')
  // A login page of some wifi also answers with 200, and would be kept forever.
  await sharp(data).stats()
  try {
    mkdirSync(dir, { recursive: true })
    // In one go, so a phone that turns off halfway doesn't leave a broken picture behind.
    writeFileSync(`${file}.tmp`, data)
    renameSync(`${file}.tmp`, file)
  } catch (error) { console.error('Could not keep a picture:', error.message) }
  return data
}

/** /zoom: the same as below, but people see a small part of it that gets bigger. */
export const createPokeZoom = ({ closeUps = makeCloseUps, ...options } = {}) => createPokeGuess({ ...options, hintsAt: [7000, 14_000], draw: async art => ({ shots: await closeUps(art) }) })

/** "Who's that Pokémon?", as a race with many of them. People see its shape and name it. `draw` makes what they get to see. */
export function createPokeGuess({ pick = list => list[randomInt(list.length)], later = setTimeout, fetchArt = fetchPokemonArt, silhouette = makeSilhouette, reveal = makeReveal, draw = async art => ({ shape: await silhouette(art) }), hintsAt } = {}) {
  const matches = (target, text) => {
    const said = clean(text)
    if (!said) return false
    if (target === 'nidoran') return /^nidoran ?(?:m|f|male|female|boy|girl)?$/.test(said)
    return said === target || (target === 'mr mime' && said === 'mrmime') || (!KNOWN.has(said) && said.length >= 4 && target.length >= 5 && almost(target, said))
  }

  async function ask(race) {
    for (let attempt = 0; attempt < TRIES; attempt++) {
      const { id, name } = pick(GEN1.map((name, index) => ({ id: index + 1, name })).filter(({ id }) => !race.had.includes(id)))
      race.had.push(id)
      try {
        const art = await fetchArt(id)
        return { name, title: DISPLAY(name), hint: hintFor(name), ...await draw(art), picture: await reveal(art) }
      } catch (error) { console.error('Could not get a Pokémon picture:', error.message) }
    }
    return null
  }
  const race = createRaces({ ask, isRight: ({ name }, text) => matches(name, text), hintsAt, later })

  return {
    race,
    isOn: race.isOn,
    isStarter: race.isStarter,
    stop: race.stop,
    guess: race.guess,
    /** Any Pokémon counts as a guess. Everything else is just people talking. */
    isGuess(chat, text) {
      const question = race.current(chat)
      return race.isRunning(chat) && (KNOWN.has(clean(text)) || Boolean(question && matches(question.name, text)))
    },
    /** Whether a text gives the current answer away. */
    isSpoiled(chat, text) {
      const question = race.current(chat)
      return Boolean(question) && ` ${clean(text.replace(/[^\p{L}\p{M}'’.]+/gu, ' ').replace(/\.(?=\S)/g, ' '))} `.includes(` ${question.name} `)
    }
  }
}
