import { randomInt } from 'node:crypto'

const END_MS = 45_000
/** Anything newer is still on everyone's screen. */
const OLD_ENOUGH_MS = 30 * 60_000
const LATEST = 15
const OPTIONS = 4
const FEWEST = 3
const REMEMBER = 100
const LETTERS = 'ABCD'

const clean = text => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()
// Nobody's bad day or bank details should end up in a game.
const SERIOUS = /\b(?:died|dead body|death|passed away|funeral|rip|hospital|icu|ambulance|surgery|cancer|accident|suicide|depress\w*|pregnan\w*|abus\w*|rape\w*|password|passcode|otp|upi|cvv|aadhaa?r)\b/i

/** Whether a message works as a riddle: a few words, and nothing private, serious or meant for the bot. */
export const isRiddle = text => text.length <= 200 && (text.match(/\p{L}+/gu) ?? []).length >= 4 && !/^\s*[/.!]/.test(text) &&
  !/@|https?:|www\./i.test(text) && !/\d(?:[\s-]?\d){4,}/.test(text) && !SERIOUS.test(text)

/** Guess who wrote an old message. One round at a time per chat, one guess per person, first right one wins. No AI. */
export function createWhoSaid({ random = randomInt, later = setTimeout, now = Date.now } = {}) {
  const games = new Map()
  const used = new Map()
  const take = list => list.splice(random(list.length), 1)[0]

  /** Which option a text means: its letter, the whole name, or a first name only one of them has. */
  const optionOf = ({ options }, text) => {
    const letter = /^\s*([a-d])\s*[).]?\s*$/i.exec(text)?.[1]
    if (letter) return options[LETTERS.indexOf(letter.toUpperCase())]
    const said = clean(text)
    if (!said) return undefined
    const first = options.filter(({ name }) => said.length > 2 && clean(name).split(' ')[0] === said)
    return options.find(({ name }) => clean(name) === said) ?? (first.length === 1 ? first[0] : undefined)
  }

  return {
    isOn: chat => games.has(chat),
    isStarter: (chat, ids) => Boolean(games.get(chat)?.starter?.some(id => ids.includes(id))),
    stop: chat => games.delete(chat),
    /**
     * Picks a message and returns { text, options }, or null when there aren't enough to pick from.
     * `messages` are oldest first, `saved` are lines of /lore, `people` lists of ids, and `end` is called when time runs out.
     * `isActive(ids)` tells who talked this week, also before the bot was started.
     */
    start(chat, { messages, saved = [], people, nameOf, isActive = () => false, starter = [], end }) {
      const named = people.map(ids => ({ ids, name: nameOf(ids) })).filter(({ name }) => name)
      const wrote = ({ ids }, message) => message.ids.some(id => ids.includes(id)), all = [...saved, ...messages]
      // Two people with the same name can't be told apart, and someone who never talks is no real option.
      const talkers = named.filter(person => named.filter(({ name }) => clean(name) === clean(person.name)).length === 1 && (isActive(person.ids) || all.some(message => wrote(person, message))))
      if (talkers.length < FEWEST) return null
      const recent = used.get(chat) ?? []
      const riddles = [...saved, ...messages.slice(0, -LATEST)].filter(({ id, text, at }) => now() - at >= OLD_ENOUGH_MS && !recent.includes(id) && isRiddle(text))
      const authors = talkers.map(person => ({
        person,
        own: riddles.filter(message => wrote(person, message) && !` ${clean(message.text)} `.includes(` ${clean(person.name).split(' ')[0]} `) &&
          !all.some(other => !wrote(person, other) && clean(other.text) === clean(message.text)))
      })).filter(({ own }) => own.length)
      if (!authors.length) return null
      // The person first and then the message, or it would nearly always be whoever talks the most.
      const { person, own } = authors[random(authors.length)], message = own[random(own.length)]
      const others = talkers.filter(other => other !== person), mixed = [person]
      while (mixed.length < OPTIONS && others.length) mixed.push(take(others))
      const options = []
      while (mixed.length) options.push(take(mixed))
      const game = { message, person, options, starter, guessed: new Set(), wrong: new Set() }
      games.set(chat, game)
      used.set(chat, [...recent, message.id].slice(-REMEMBER))
      later(() => { if (games.get(chat) === game) { games.delete(chat); end({ name: person.name, message }) } }, END_MS).unref?.()
      return { id: message.id, text: message.text.replace(/\s+/g, ' ').trim(), options: options.map(({ name }, index) => ({ letter: LETTERS[index], name })) }
    },
    /** Whether a plain message is a guess. After their one guess, people are just talking again. */
    isGuess(chat, sender, text) {
      const game = games.get(chat)
      return Boolean(game) && !sender.some(id => game.guessed.has(id)) && Boolean(optionOf(game, text))
    },
    /** Plays a guess: 'won', 'wrong', 'over' when only the answer is left, or 'told' when the author gave it away. Null when it's too late. */
    guess(chat, sender, text) {
      if (!this.isGuess(chat, sender, text)) return null
      const game = games.get(chat), { person, message, options } = game, option = optionOf(game, text)
      for (const id of sender) game.guessed.add(id)
      const right = option === person
      if (!right) {
        game.wrong.add(option)
        if (game.wrong.size < options.length - 1) return { result: 'wrong' }
      }
      games.delete(chat)
      return { result: !right ? 'over' : sender.some(id => person.ids.includes(id)) ? 'told' : 'won', name: person.name, message }
    }
  }
}
