import { randomInt } from 'node:crypto'
import { createRaces, hintFor, personOf } from './race.js'

const HINT_MS = 20_000
const END_MS = 45_000
const REMEMBER = 60
const MAX_WRONG = 3

// Code, name, then other names people use. Chad and Monaco are left out: nobody can tell them from Romania and Indonesia.
const COUNTRIES = `IN india,bharat|PK pakistan|BD bangladesh|LK sri lanka|NP nepal|BT bhutan|MV maldives|AF afghanistan|CN china|JP japan|KR south korea,korea|KP north korea|MN mongolia
VN vietnam|TH thailand|MY malaysia|SG singapore|ID indonesia,monaco|PH philippines,phillipines,philipines|MM myanmar,burma|KH cambodia|LA laos|BN brunei|AE uae,united arab emirates,emirates|SA saudi arabia,saudi,saudi arab,ksa|QA qatar|KW kuwait|OM oman|BH bahrain
IR iran|IQ iraq|SY syria|JO jordan|LB lebanon|IL israel|TR turkey,turkiye|YE yemen|KZ kazakhstan|UZ uzbekistan|KG kyrgyzstan|GE georgia|AM armenia|AZ azerbaijan
GB uk,united kingdom,britain,great britain,england|IE ireland|FR france|DE germany|IT italy|ES spain|PT portugal|NL netherlands,holland|BE belgium|CH switzerland|AT austria|SE sweden|NO norway|DK denmark|FI finland|IS iceland
PL poland|CZ czech republic,czechia,czech|SK slovakia|HU hungary|RO romania,chad|BG bulgaria|GR greece|HR croatia|RS serbia|SI slovenia|AL albania|MK north macedonia,macedonia|BA bosnia,bosnia and herzegovina,bosnia herzegovina|ME montenegro|UA ukraine|RU russia|EE estonia|LV latvia|LT lithuania|MT malta|CY cyprus|VA vatican,vatican city
US usa,united states,america,us,united states of america|CA canada|MX mexico|CU cuba|JM jamaica|HT haiti|PA panama|CR costa rica|GT guatemala|BS bahamas|BB barbados|TT trinidad and tobago,trinidad,trinidad tobago
BR brazil|AR argentina|CL chile|PE peru|CO colombia|VE venezuela|EC ecuador|BO bolivia|PY paraguay|UY uruguay|GY guyana
EG egypt|MA morocco,morroco|DZ algeria|TN tunisia|LY libya|NG nigeria|GH ghana|KE kenya|ET ethiopia|TZ tanzania|UG uganda|RW rwanda|ZA south africa|ZW zimbabwe|ZM zambia|NA namibia|BW botswana|SN senegal|CM cameroon|CI ivory coast,cote divoire,cote d ivoire|SO somalia|SD sudan|MG madagascar|MU mauritius|SC seychelles|AO angola|MZ mozambique|GM gambia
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

/** Name the country, first one wins. One flag on its own, or a race with many of them. */
export function createFlags({ pick = list => list[randomInt(list.length)], later = setTimeout } = {}) {
  const games = new Map()
  const used = new Map()

  const matches = (names, text) => {
    const said = clean(text)
    // One typo is fine in longer names, but Gambia isn't a typo of Zambia.
    return names.includes(said) || (!known.has(said) && said.length >= 6 && names.some(name => name.length >= 6 && almost(name, said)))
  }
  /** A flag that wasn't up lately in this chat. */
  const draw = chat => {
    const recent = used.get(chat) ?? [], { code, names } = pick(COUNTRIES.filter(({ code }) => !recent.includes(code)))
    used.set(chat, [...recent, code].slice(-REMEMBER))
    return { flag: emoji(code), names, hint: hintFor(names[0]) }
  }
  const race = createRaces({ ask: ({ chat }) => draw(chat), isRight: ({ names }, text) => matches(names, text), later })
  const namesNow = chat => (games.get(chat) ?? race.current(chat))?.names

  return {
    race,
    isOn: chat => games.has(chat) || race.isOn(chat),
    isStarter: (chat, ids) => race.isStarter(chat, ids) || Boolean(games.get(chat)?.starter.some(id => ids.includes(id))),
    /** Returns the flag. `hint` and `end` are called later, unless someone got it by then. */
    start(chat, { hint, end, starter = [] }) {
      const { flag, names, hint: letters } = draw(chat), game = { names, starter, wrong: new Map() }
      games.set(chat, game)
      const stillOn = act => () => { if (games.get(chat) === game) act() }
      later(stillOn(() => hint(letters)), HINT_MS).unref?.()
      later(stillOn(() => { games.delete(chat); end(names[0]) }), END_MS).unref?.()
      return flag
    },
    /** Ends a single flag without a winner and returns the country. A race goes on. */
    giveUp(chat) {
      const name = games.get(chat)?.names[0]
      games.delete(chat)
      return name
    },
    stop(chat) { games.delete(chat); race.stop(chat) },
    /** Whether a text gives the current answer away. */
    isSpoiled: (chat, text) => Boolean(namesNow(chat)?.some(name => name !== 'us' && ` ${clean(text)} `.includes(` ${name} `))),
    /** Any country counts as a guess. Everything else is just people talking. */
    isGuess: (chat, text) => {
      const names = namesNow(chat)
      return Boolean(names || race.isRunning(chat)) && (known.has(clean(text)) || Boolean(names && matches(names, text)))
    },
    /**
     * Plays a guess. Returns { country } for the winner, with the `number`, `total` and `score` of a race, { out: true } once when someone has
     * used up their wrong answers, and null when there is nothing to say.
     */
    guess(chat, ids, text) {
      if (race.isOn(chat)) {
        const result = race.guess(chat, ids, text)
        return result?.question ? { ...result, country: result.question.names[0] } : result
      }
      const game = games.get(chat), person = personOf(ids), wrong = game?.wrong.get(person) ?? 0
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
