import { randomInt } from 'node:crypto'
import { SCRAMBLES } from './content.js'
import { createRaces } from './race.js'

export const SCRAMBLE_ROUNDS = 10
/** How many words of each length have to come up in a group before one may come again. */
const REST = 0.7
const TRIES = 30

const ALL = Object.entries(SCRAMBLES).flatMap(([topic, words]) => words.trim().split(/\s+/).map(word => ({ word, topic })))
/** Longer words the further the game is. */
const LEVELS = [[4, 5], [6, 7], [8, 12]].map(([from, to]) => ALL.filter(({ word }) => word.length >= from && word.length <= to))
const levelOf = round => round < 3 ? 0 : round < 7 ? 1 : 2

const lettersOf = text => text.toLowerCase().replace(/[^a-z]/g, '')
const sorted = word => [...word].sort().join('')
/** What someone answered: one word, with or without something like "!" behind it. Empty for anything else. */
const answerIn = text => /^\s*[a-z]+\s*[.!?]*\s*$/i.test(text) ? lettersOf(text) : ''

/** The letters of a word in another order, with at most half of them where they belong. `random(n)` gives a whole number below n. */
export function scrambled(word, random = randomInt) {
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const letters = [...word]
    for (let at = letters.length - 1; at > 0; at--) { const to = random(at + 1); [letters[at], letters[to]] = [letters[to], letters[at]] }
    if (letters.filter((letter, at) => letter === word[at]).length <= word.length / 2 && letters.join('') !== word) return letters.join('')
  }
  // With very bad luck: every letter one further.
  return word.slice(1) + word[0]
}

/** Ten words with their letters mixed up, and the first one to put them right takes the point. No AI. With a `store`, a restart doesn't bring the last words back. */
export function createScramble({ store = { data: {}, save() {} }, random = randomInt, later = setTimeout } = {}) {
  /** The last words of each group, by how long they are. */
  const used = store.data.used ??= {}
  function ask({ chat, round }) {
    const level = levelOf(round), words = LEVELS[level], key = `${chat} ${level}`
    const recent = used[key] ?? [], fresh = words.filter(({ word }) => !recent.includes(word)), { word, topic } = fresh[random(fresh.length)]
    used[key] = [...recent, word].slice(-Math.floor(words.length * REST))
    store.save()
    return { word, topic, letters: scrambled(word, random).toUpperCase().split('').join(' '), hint: word.toUpperCase().split('').map((letter, at) => at < 2 ? letter : '_').join(' ') }
  }
  const race = createRaces({ ask, isRight: ({ word }, text) => answerIn(text) === word, later })

  return {
    race,
    isOn: race.isOn,
    isStarter: race.isStarter,
    stop: race.stop,
    guess: race.guess,
    /** Only a word made of the same letters is a guess. Everything else is just people talking. */
    isGuess(chat, text) {
      const { word } = race.current(chat) ?? {}, said = answerIn(text)
      return Boolean(word) && sorted(said) === sorted(word)
    },
    /** Whether someone wants the bot to put the letters in order for them. */
    asksForHelp(chat, text) {
      const { letters } = race.current(chat) ?? {}
      return Boolean(letters) && (lettersOf(text).includes(lettersOf(letters)) || /\b(?:answer|ans|solve|unscramble|jumble|scrambled?|hint|(?:which|what|whats|konsa|kaunsa) (?:is )?(?:the |this |that )?(?:word|shabd))\b/i.test(text.replace(/['’]/g, '')))
    },
    /** Whether a text gives the current word away. */
    isSpoiled(chat, text) {
      const { word } = race.current(chat) ?? {}
      return Boolean(word) && new RegExp(`(?<![a-z])${word}(?![a-rt-z])`, 'i').test(text)
    }
  }
}
