import { randomInt } from 'node:crypto'

const HINT_MS = 20_000
const END_MS = 45_000
const REMEMBER = 60
const MAX_WRONG = 3

// Code, name, then other names people use. Chad and Monaco are left out: nobody can tell them from Romania and Indonesia.
const COUNTRIES = `IN india,bharat|PK pakistan|BD bangladesh|LK sri lanka|NP nepal|BT bhutan|MV maldives|AF afghanistan|CN china|JP japan|KR south korea,korea|KP north korea|MN mongolia
VN vietnam|TH thailand|MY malaysia|SG singapore|ID indonesia,monaco|PH philippines|MM myanmar,burma|KH cambodia|LA laos|BN brunei|AE uae,united arab emirates,emirates|SA saudi arabia,saudi|QA qatar|KW kuwait|OM oman|BH bahrain
IR iran|IQ iraq|SY syria|JO jordan|LB lebanon|IL israel|TR turkey,turkiye|YE yemen|KZ kazakhstan|UZ uzbekistan|KG kyrgyzstan|GE georgia|AM armenia|AZ azerbaijan
GB uk,united kingdom,britain,great britain|IE ireland|FR france|DE germany|IT italy|ES spain|PT portugal|NL netherlands,holland|BE belgium|CH switzerland|AT austria|SE sweden|NO norway|DK denmark|FI finland|IS iceland
PL poland|CZ czech republic,czechia|SK slovakia|HU hungary|RO romania,chad|BG bulgaria|GR greece|HR croatia|RS serbia|SI slovenia|AL albania|MK north macedonia,macedonia|BA bosnia,bosnia and herzegovina|ME montenegro|UA ukraine|RU russia|EE estonia|LV latvia|LT lithuania|MT malta|CY cyprus|VA vatican,vatican city
US usa,united states,america,us|CA canada|MX mexico|CU cuba|JM jamaica|HT haiti|PA panama|CR costa rica|GT guatemala|BS bahamas|BB barbados|TT trinidad and tobago,trinidad
BR brazil|AR argentina|CL chile|PE peru|CO colombia|VE venezuela|EC ecuador|BO bolivia|PY paraguay|UY uruguay|GY guyana
EG egypt|MA morocco|DZ algeria|TN tunisia|LY libya|NG nigeria|GH ghana|KE kenya|ET ethiopia|TZ tanzania|UG uganda|RW rwanda|ZA south africa|ZW zimbabwe|ZM zambia|NA namibia|BW botswana|SN senegal|CM cameroon|CI ivory coast|SO somalia|SD sudan|MG madagascar|MU mauritius|SC seychelles|AO angola|MZ mozambique|GM gambia
AU australia|NZ new zealand|FJ fiji|PG papua new guinea`.split(/[|\n]/).map(line => ({ code: line.slice(0, 2), names: line.slice(3).split(',') }))

const clean = text => text.normalize('NFD').toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim().replace(/^(?:its |it is |is it )?(?:the )?/, '')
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

/** Whether someone wants to be told the answer, in English or Hinglish. Only asked while a flag is up. */
export function asksForAnswer(text) {
  const said = text.toLowerCase().replace(/['’]/g, '').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim()
  if (!said || said.split(' ').length > 12) return false
  return /\b(answer|ans|solution|reveal|give up|gave up|giving up|skip|jawab|(?:tell|show) (?:me|us)$|just tell|bata|batao|batado|btao|bta)\b/.test(said) ||
    (/\b(what|whats|which|whose|name|guess|identify|kya|konsa|kaunsa|konse|kaunse|kiska|kis|kon|kaun)\b/.test(said) && /\b(flag|country|nation|desh|jhanda|jhande)\b/.test(said)) ||
    /^(?:so |ok |bro |bhai )?(?:what|whats|which|kya|konsa|kaunsa)(?: one)?(?: is| was| hai)? ?(?:it|this|that|ye|yeh|hai)?(?: hai| bro| bhai)?$/.test(said)
}

/** Name the country, first one wins. One flag at a time per chat. */
export function createFlags({ pick = list => list[randomInt(list.length)], later = setTimeout } = {}) {
  const games = new Map()
  const used = new Map()

  const matches = (names, text) => {
    const said = clean(text)
    // One typo is fine in longer names, but Gambia isn't a typo of Zambia.
    return names.includes(said) || (!known.has(said) && said.length >= 6 && names.some(name => name.length >= 6 && almost(name, said)))
  }

  return {
    isOn: chat => games.has(chat),
    /** Returns the flag. `hint` and `end` are called later, unless someone got it by then. */
    start(chat, { hint, end }) {
      const recent = used.get(chat) ?? []
      const { code, names } = pick(COUNTRIES.filter(({ code }) => !recent.includes(code)))
      used.set(chat, [...recent, code].slice(-REMEMBER))
      const game = { names, wrong: new Map() }
      games.set(chat, game)
      const stillOn = act => () => { if (games.get(chat) === game) act() }
      later(stillOn(() => hint(names[0].replace(/\B[a-z]/g, '_').split('').join(' '))), HINT_MS).unref?.()
      later(stillOn(() => { games.delete(chat); end(names[0]) }), END_MS).unref?.()
      return emoji(code)
    },
    /** Ends the game without a winner and returns the country. */
    giveUp(chat) {
      const name = games.get(chat)?.names[0]
      games.delete(chat)
      return name
    },
    /** Whether a text gives the current answer away. */
    isSpoiled: (chat, text) => Boolean(games.get(chat)?.names.some(name => name.length > 2 && ` ${clean(text)} `.includes(` ${name} `))),
    /** Any country counts as a guess. Everything else is just people talking. */
    isGuess: (chat, text) => games.has(chat) && (known.has(clean(text)) || matches(games.get(chat).names, text)),
    /**
     * Plays a guess. Returns { country } for the winner, { out: true } once when someone has used up their wrong answers,
     * and null when there is nothing to say.
     */
    guess(chat, person, text) {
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
