import { randomInt } from 'node:crypto'
import { DILEMMAS } from './content.js'
import { LINES } from './voice.js'

const ANSWER_MS = 120_000
const GUESS_MS = 45_000
/** How many of the questions have to come up before one may come again. */
const REST = 0.7
/** How long someone still hears that they're too late, instead of a chat with the AI. */
const LATE_MS = 10 * 60_000
export const WYR_PRIZE = 300
/** For the one who was asked, for everyone who got them wrong. The other way round, they'd just tell their friends. */
const FOOLED = 80

const same = (ids, others) => ids.some(id => others.includes(id))
const wordsIn = text => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
/** Reads "A", "b)", "option 2" and "A bro 😂" as 0 or 1. Null for anything else, like "a or b?". */
function choiceOf(text) {
  const words = wordsIn(text), [said, ...more] = words.filter(word => !/^(?:option|bro|bruh|lol|haha+|pls|please|obviously|definitely|final|ofc|wala|wali)$/.test(word))
  return words.length <= 4 && !more.length && /^[ab12]$/.test(said ?? '') ? 'a1'.includes(said) ? 0 : 1 : null
}

/**
 * Would you rather, about one person: they pick in private, and then their friends guess what they picked. No AI.
 * `say(chat, text)` sends something, and `pay(chat, ids, amount)` returns how many coins someone really got.
 */
export function createWyr({ say, pay, random = randomInt, later = setTimeout, now = Date.now }) {
  const games = new Map()
  const used = new Map()
  /** Who was asked last in each group, and until when. */
  const ended = new Map()
  const end = chat => { const game = games.get(chat); games.delete(chat); if (game) ended.set(chat, { ids: game.ids, at: now() }) }
  const after = (chat, game, ms, act) => { later(() => { if (games.get(chat) === game) act() }, ms)?.unref?.() }

  function reveal(chat, game) {
    end(chat)
    const { ids, name, options, pick, guesses } = game
    const knew = guesses.filter(({ choice }) => choice === pick).map(({ ids, name }) => ({ name, coins: pay(chat, ids, WYR_PRIZE) }))
    const wrong = guesses.filter(({ choice }) => choice !== pick).map(({ name }) => name)
    say(chat, LINES.wyrReveal({ name, letter: 'AB'[pick], picked: options[pick], knew, wrong, coins: wrong.length ? pay(chat, ids, wrong.length * FOOLED) : 0 }))
  }

  return {
    isOn: chat => games.has(chat),
    isStarter: (chat, ids) => Boolean(games.get(chat)) && same(games.get(chat).ids, ids),
    /** Picks a question for someone and returns its two options. The clock waits for `go`, because it has to reach them first. */
    start(chat, ids, name) {
      const recent = used.get(chat) ?? [], fresh = DILEMMAS.map((_, index) => index).filter(index => !recent.includes(index))
      const index = fresh[random(fresh.length)]
      used.set(chat, [...recent, index].slice(-Math.floor(DILEMMAS.length * REST)))
      games.set(chat, { ids, name, options: DILEMMAS[index], pick: null, guesses: [] })
      return DILEMMAS[index]
    },
    go(chat) {
      const game = games.get(chat)
      if (game) after(chat, game, ANSWER_MS, () => { if (game.pick === null) { end(chat); say(chat, LINES.wyrSilent(game.name)) } })
    },
    stop: end,
    /** What someone sends in private. Returns what to answer, or null when it's about something else. */
    answer(ids, text) {
      const choice = choiceOf(text), mine = [...games].filter(([, game]) => same(game.ids, ids))
      // With a question in two groups, they come in the order they were asked.
      const [chat, game] = mine.find(([, game]) => game.pick === null) ?? []
      if (choice === null) return game && !/^\s*\//.test(text) && wordsIn(text).length <= 3 ? LINES.wyrUnclear : null
      if (!game) return mine.length ? LINES.wyrFinal : [...ended.values()].some(last => same(last.ids, ids) && now() - last.at < LATE_MS) ? LINES.tooLate : null
      game.pick = choice
      say(chat, LINES.wyrGuess(game.name, game.options, GUESS_MS / 1000, WYR_PRIZE))
      after(chat, game, GUESS_MS, () => reveal(chat, game))
      return LINES.wyrLocked('AB'[choice], game.options[choice])
    },
    /** Whether a plain message in the group is a guess. Everyone has one, and the one it's about has none. */
    isGuess(chat, ids, text) {
      const game = games.get(chat)
      return Boolean(game) && game.pick !== null && !/\d/.test(text) && choiceOf(text) !== null && !same(game.ids, ids) && !game.guesses.some(guess => same(guess.ids, ids))
    },
    guess(chat, ids, name, text) {
      if (!this.isGuess(chat, ids, text)) return false
      games.get(chat).guesses.push({ ids, name, choice: choiceOf(text) })
      return true
    }
  }
}
