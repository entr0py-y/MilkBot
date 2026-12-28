import { randomInt } from 'node:crypto'
import { createRaces } from './race.js'

export const MATH_ROUNDS = 10
/** A text that's only a number, like "84", "= 84" or "1,024!". */
const NUMBER = /^\s*=?\s*(\d{1,3}(?:,\d{3})+|\d{1,6})\s*[.!]?\s*$/

/** A sum for a round, harder the further the game is. The answer is never below zero. `random(n)` gives a whole number below n. */
export function sum(round, random = randomInt) {
  const from = (low, high) => low + random(high - low + 1)
  if (round < 3) {
    const [a, b] = [from(12, 99), from(12, 99)]
    return random(2) ? { question: `${a} + ${b}`, answer: a + b } : { question: `${Math.max(a, b)} − ${Math.min(a, b)}`, answer: Math.abs(a - b) }
  }
  if (round < 6) {
    const [a, b] = [from(3, 12), from(6, 19)]
    return { question: `${b} × ${a}`, answer: a * b }
  }
  if (round < 8) {
    const [a, b, c] = [from(11, 60), from(3, 9), from(3, 12)]
    // The one that gets people who go left to right.
    return { question: `${a} + ${b} × ${c}`, answer: a + b * c }
  }
  const [a, b] = [from(12, 29), from(11, 19)]
  return { question: `${a} × ${b}`, answer: a * b }
}

const read = text => { const [, digits] = NUMBER.exec(text) ?? []; return digits ? Number(digits.replace(/,/g, '')) : null }

/** Ten sums, and the first right answer takes the point. No AI. */
export function createMath({ random = randomInt, later = setTimeout } = {}) {
  const race = createRaces({ ask: ({ round }) => sum(round, random), isRight: ({ answer }, text) => read(text) === answer, hintsAt: [], later })
  return {
    race,
    isOn: race.isOn,
    isStarter: race.isStarter,
    stop: race.stop,
    guess: race.guess,
    isGuess: (chat, text) => race.isRunning(chat) && read(text) !== null,
    /** Whether someone wants the bot to work out the sum for them. */
    asksForHelp(chat, text) {
      const { question } = race.current(chat) ?? {}
      if (!question) return false
      const numbers = text.match(/\d+/g) ?? []
      return question.match(/\d+/g).every(number => numbers.includes(number)) || /\b(?:answer|ans|solve)\b/i.test(text)
    },
    /** Whether a text gives the current answer away. */
    isSpoiled(chat, text) {
      const { answer } = race.current(chat) ?? {}
      return answer !== undefined && new RegExp(`(?<!\\d)${answer}(?!\\d)`).test(text.replace(/(?<=\d),(?=\d)/g, ''))
    }
  }
}
