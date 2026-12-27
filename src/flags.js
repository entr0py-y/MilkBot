import { randomInt } from 'node:crypto'

const HINT_MS = 20_000
const END_MS = 45_000
const REMEMBER = 60
const MAX_WRONG = 3
export const RACE_ROUNDS = 15
export const RACE_PRIZES = [120, 70, 40]
export const RACE_PARTICIPATION = 15
const RACE_JOIN_MS = 30_000
const RACE_HINT_MS = 10_000
const RACE_ROUND_MS = 22_000
const RACE_GAP_MS = 1800

// Code, name, then other names people use. Chad and Monaco are left out: nobody can tell them from Romania and Indonesia.
const COUNTRIES = `IN india,bharat|PK pakistan|BD bangladesh|LK sri lanka|NP nepal|BT bhutan|MV maldives|AF afghanistan|CN china|JP japan|KR south korea,korea|KP north korea|MN mongolia
VN vietnam|TH thailand|MY malaysia|SG singapore|ID indonesia,monaco|PH philippines|MM myanmar,burma|KH cambodia|LA laos|BN brunei|AE uae,united arab emirates,emirates|SA saudi arabia,saudi|QA qatar|KW kuwait|OM oman|BH bahrain
IR iran|IQ iraq|SY syria|JO jordan|LB lebanon|IL israel|TR turkey,turkiye|YE yemen|KZ kazakhstan|UZ uzbekistan|KG kyrgyzstan|GE georgia|AM armenia|AZ azerbaijan
GB uk,united kingdom,britain,great britain|IE ireland|FR france|DE germany|IT italy|ES spain|PT portugal|NL netherlands,holland|BE belgium|CH switzerland|AT austria|SE sweden|NO norway|DK denmark|FI finland|IS iceland
PL poland|CZ czech republic,czechia,czech|SK slovakia|HU hungary|RO romania,chad|BG bulgaria|GR greece|HR croatia|RS serbia|SI slovenia|AL albania|MK north macedonia,macedonia|BA bosnia,bosnia and herzegovina,bosnia herzegovina|ME montenegro|UA ukraine|RU russia|EE estonia|LV latvia|LT lithuania|MT malta|CY cyprus|VA vatican,vatican city
US usa,united states,america,us,united states of america|CA canada|MX mexico|CU cuba|JM jamaica|HT haiti|PA panama|CR costa rica|GT guatemala|BS bahamas|BB barbados|TT trinidad and tobago,trinidad,trinidad tobago
BR brazil|AR argentina|CL chile|PE peru|CO colombia|VE venezuela|EC ecuador|BO bolivia|PY paraguay|UY uruguay|GY guyana
EG egypt|MA morocco|DZ algeria|TN tunisia|LY libya|NG nigeria|GH ghana|KE kenya|ET ethiopia|TZ tanzania|UG uganda|RW rwanda|ZA south africa|ZW zimbabwe|ZM zambia|NA namibia|BW botswana|SN senegal|CM cameroon|CI ivory coast,cote divoire,cote d ivoire|SO somalia|SD sudan|MG madagascar|MU mauritius|SC seychelles|AO angola|MZ mozambique|GM gambia
AU australia|NZ new zealand|FJ fiji|PG papua new guinea`.split(/[|\n]/).map(line => ({ code: line.slice(0, 2), names: line.slice(3).split(',') }))

/** Every pair of flag letters that is a flag. */
const FLAGS = new Set('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET EU FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM UN US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW'.split(' '))
export const isFlag = pair => FLAGS.has([...pair].map(letter => String.fromCharCode(letter.codePointAt(0) - 0x1f1e6 + 65)).join(''))

const clean = text => text.normalize('NFD').toLowerCase().replace(/&/g, ' and ').replace(/-/g, ' ').replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim().replace(/^(?:its |it is |is it )?(?:the )?/, '')
const known = new Set(COUNTRIES.flatMap(({ names }) => names))
const emoji = code => String.fromCodePoint(...[...code].map(letter => 0x1f1e6 + letter.charCodeAt(0) - 65))

/** Whether two words differ by at most one letter typed wrong, missing or added. */
function almost(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false
  let start = 0
  while (start < a.length && a[start] === b[start]) start++
  const [rest, other] = [a.slice(start), b.slice(start)]
  return rest.slice(1) === other.slice(1) || rest.slice(1) === other || rest === other.slice(1)
}

const FILLER = 'a|the|this|that|it|one|ok|please|pls|plz|just|can|we|you|me|us|bro|bhai|yaar|yar|ab|abhi|acha|toh|to|na|naa|mujhe|hume|ye|yeh|isko|iska|uska|ka|ki|ke|kya|hai|konsa|kaunsa|naam|name|country|flag|desh|jhanda|de|do|dena|kar|karo'
const ASKS = new RegExp(`^(?:(?:${FILLER}) )*(?:solution|skip|bata|batao|batado|btao|bta)(?: (?:${FILLER}))*$`)

/** Whether someone wants to be told the answer, in English or Hinglish. Only asked while a flag is up. */
export function asksForAnswer(text) {
  const said = text.toLowerCase().replace(/['’]/g, '').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim()
  if (!said || said.split(' ').length > 12) return false
  return /\b(answer|ans|reveal|give up|gave up|giving up|jawab|(?:tell|show) (?:me|us)$|just tell)\b/.test(said) ||
    // "ek joke bata" is about something else, so with these the rest may only be filler.
    ASKS.test(said) ||
    (/\b(what|whats|which|whose|name|guess|identify|kya|konsa|kaunsa|konse|kaunse|kiska|kis|kon|kaun)\b/.test(said) && /\b(flag|country|nation|desh|jhanda|jhande)\b/.test(said)) ||
    /^(?:so |ok |bro |bhai )?(?:what|whats|which|kya|konsa|kaunsa)(?: one)?(?: is| was| hai)? ?(?:it|this|that|ye|yeh|hai)?(?: hai| bro| bhai)?$/.test(said)
}

/** Name the country, first one wins. Supports single flags and 15-flag reaction races. */
export function createFlags({ pick = list => list[randomInt(list.length)], later = setTimeout } = {}) {
  const games = new Map()
  const races = new Map()
  const used = new Map()

  const matches = (names, text) => {
    const said = clean(text)
    // One typo is fine in longer names, but Gambia isn't a typo of Zambia.
    return names.includes(said) || (!known.has(said) && said.length >= 6 && names.some(name => name.length >= 6 && almost(name, said)))
  }

  const activeNames = chat => games.get(chat)?.names ?? races.get(chat)?.current?.names ?? null
  const pickCountry = exclude => {
    const pool = COUNTRIES.filter(({ code }) => !exclude.includes(code))
    return pick(pool.length ? pool : COUNTRIES)
  }

  function finishRace(chat, race) {
    if (races.get(chat) !== race) return
    races.delete(chat)
    race.phase = 'done'
    const ranked = [...race.players.values()].sort((a, b) => b.score - a.score || a.lastAt - b.lastAt)
    race.finish(ranked)
  }

  function nextRaceRound(chat, race) {
    if (races.get(chat) !== race || race.phase === 'done') return
    if (race.round >= race.rounds) return finishRace(chat, race)
    race.phase = 'playing'
    race.round++
    const { code, names } = pickCountry(race.used)
    race.used.push(code)
    const current = { names, wrong: new Map() }
    race.current = current
    const round = race.round
    const stillRound = act => () => { if (races.get(chat) === race && race.current === current) act() }
    Promise.resolve(race.onRound({ flag: emoji(code), round, total: race.rounds })).catch(() => {})
    later(stillRound(() => {
      Promise.resolve(race.onHint(names[0].replace(/\B[a-z]/g, '_').split('').join(' '), round, race.rounds)).catch(() => {})
    }), RACE_HINT_MS).unref?.()
    later(stillRound(() => {
      race.current = null
      race.phase = 'between'
      Promise.resolve(race.onTimeout(names[0], round, race.rounds)).catch(() => {})
      later(() => nextRaceRound(chat, race), RACE_GAP_MS)?.unref?.()
    }), RACE_ROUND_MS).unref?.()
  }

  return {
    isOn: chat => games.has(chat) || races.has(chat),
    isRaceOn: chat => races.has(chat),
    isRaceStarter: (chat, ids) => Boolean(races.get(chat)?.starter.some(id => ids.includes(id))),
    /** Returns the flag. `hint` and `end` are called later, unless someone got it by then. */
    start(chat, { hint, end }) {
      const recent = used.get(chat) ?? []
      const { code, names } = pickCountry(recent)
      used.set(chat, [...recent, code].slice(-REMEMBER))
      const game = { names, wrong: new Map() }
      games.set(chat, game)
      const stillOn = act => () => { if (games.get(chat) === game) act() }
      later(stillOn(() => hint(names[0].replace(/\B[a-z]/g, '_').split('').join(' '))), HINT_MS).unref?.()
      later(stillOn(() => { games.delete(chat); end(names[0]) }), END_MS).unref?.()
      return emoji(code)
    },
    /** Opens a 15-flag race lobby where people join by reacting to the lobby message. */
    async startRace(chat, { starter = [], rounds = RACE_ROUNDS, openLobby, onEmpty, onBegin, onRound, onHint, onTimeout, finish }) {
      const race = {
        phase: 'lobby', starter, rounds, messageId: null, players: new Map(),
        round: 0, used: [], current: null, scoreOrder: 0,
        onRound, onHint, onTimeout, finish
      }
      races.set(chat, race)
      const sent = await openLobby()
      if (races.get(chat) !== race) return
      race.messageId = sent?.key?.id ?? null
      later(() => {
        if (races.get(chat) !== race || race.phase !== 'lobby') return
        if (!race.players.size) { races.delete(chat); Promise.resolve(onEmpty()).catch(() => {}); return }
        Promise.resolve(onBegin([...race.players.values()])).catch(() => {})
        later(() => nextRaceRound(chat, race), RACE_GAP_MS)?.unref?.()
      }, RACE_JOIN_MS)?.unref?.()
    },
    /** Records or removes a player when someone reacts to the race lobby message. */
    reacted(chat, ids, name, messageId, emojiText) {
      const race = races.get(chat)
      if (!race || race.phase !== 'lobby' || !race.messageId || messageId !== race.messageId) return false
      const key = ids.find(id => id.endsWith('@lid')) ?? ids[0]
      if (!key) return false
      if (!emojiText) race.players.delete(key)
      else race.players.set(key, { ids, name: name || 'player', score: 0, lastAt: 0 })
      return true
    },
    /** Stops an active race and returns true if there was one. */
    stopRace(chat) {
      const race = races.get(chat)
      if (!race) return false
      race.phase = 'done'
      race.current = null
      races.delete(chat)
      return true
    },
    /** Ends the game without a winner and returns the country. */
    giveUp(chat) {
      const race = races.get(chat)
      if (race?.current) {
        const name = race.current.names[0]
        race.current = null
        race.phase = 'between'
        later(() => nextRaceRound(chat, race), RACE_GAP_MS)?.unref?.()
        return name
      }
      const name = games.get(chat)?.names[0]
      games.delete(chat)
      return name
    },
    /** Whether a text gives the current answer away. */
    isSpoiled: (chat, text) => Boolean(activeNames(chat)?.some(name => name !== 'us' && ` ${clean(text)} `.includes(` ${name} `))),
    /** Any country counts as a guess. Everything else is just people talking. */
    isGuess: (chat, text) => {
      const names = activeNames(chat)
      return Boolean(names && (known.has(clean(text)) || matches(names, text)))
    },
    /**
     * Plays a guess. Returns { country } for a round/game winner, { out: true } once when someone has used up their wrong answers,
     * and null when there is nothing to say.
     */
    guess(chat, person, text) {
      const race = races.get(chat)
      if (race) {
        if (race.phase !== 'playing' || !race.current) return null
        const player = race.players.get(person)
        if (!player) return null
        const current = race.current
        const wrong = current.wrong.get(person) ?? 0
        if (wrong >= MAX_WRONG) return null
        if (!matches(current.names, text)) {
          current.wrong.set(person, wrong + 1)
          return wrong + 1 === MAX_WRONG ? { out: true } : null
        }
        const country = current.names[0]
        race.current = null
        race.phase = 'between'
        player.score++
        player.lastAt = ++race.scoreOrder
        later(() => nextRaceRound(chat, race), RACE_GAP_MS)?.unref?.()
        return { country, isRace: true, round: race.round, total: race.rounds, score: player.score }
      }
      const game = games.get(chat)
      const wrong = game?.wrong.get(person) ?? 0
      if (!game || wrong >= MAX_WRONG) return null
      if (!matches(game.names, text)) {
        game.wrong.set(person, wrong + 1)
        return wrong + 1 === MAX_WRONG ? { out: true } : null
      }
      games.delete(chat)
      return { country: game.names[0] }
    }
  }
}
