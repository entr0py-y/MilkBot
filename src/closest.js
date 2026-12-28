import { randomInt } from 'node:crypto'
import { NUMBERS } from './numbers.js'
import { createRaces } from './race.js'

export const CLOSEST_ROUNDS = 10
/** How much of the questions a group has to see before one may come again. */
const REST = 0.7
const TIMES = { hundred: 100, k: 1e3, thousand: 1e3, hazar: 1e3, hazaar: 1e3, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, million: 1e6, mil: 1e6, mn: 1e6, crore: 1e7, crores: 1e7, cr: 1e7, billion: 1e9, bn: 1e9 }
/** What people write for a unit. */
const SHORT = {
  metres: ['m/s', 'm', 'mtr', 'mtrs', 'meter', 'meters'], km: ['km/s', 'kms', 'kilometers', 'kilometres'], cm: ['cms', 'centimeters', 'centimetres'], 'km/h': ['kmh', 'kmph', 'kph', 'km per hour'],
  seconds: ['s', 'sec', 'secs'], minutes: ['min', 'mins'], hours: ['h', 'hr', 'hrs'], years: ['yr', 'yrs', 'years old'], '°C': ['c', '°', 'degree', 'degrees', 'celsius', 'degrees celsius'],
  dollars: ['$', 'usd', 'bucks'], points: ['pts'], countries: ['country'], episodes: ['eps', 'ep'], 'billion years': ['billion', 'bn', 'years', 'yrs', 'bn years', 'bn yrs', 'billion yrs']
}
const BEFORE = /^(?:(?:(?:i think|i guess|i say|my guess|guess|maybe|probably|around|abt|about|almost|nearly|approx(?:imately)?|roughly|exactly|like|its|it's|it is|is it|is|in|year|ans|answer|ok|okay|bhai|bro|bruh|yaar|ig|shayad|lagbhag|takriban|karib|umm*|uhh*|hmm*)(?![a-z])|\$|~)[\s,.:]*)+/
const AFTER = /(?:[\s,.]*\b(?:bro|bruh|bhai|yaar|lol|lmao|ha(?:ha)+h?|ig|i guess|i think|maybe|probably|approx|or so|final|pakka|hi|hai|hoga|honge|lagta|sure|for sure|around))+$/
const SMALL = 'zero one two three four five six seven eight nine ten eleven twelve'.split(' ')

const ASKS = /^(?:how|what|whats|which|when|kitn[aei]|kaunsa|konsa|kab)$/
/** Words that don't say what a question is about. */
const FILLER = new Set('how many much tall long far deep high wide old fast what whats which when year number does have with from first there their were will come came start this that these those it is the a an of in to was are do did me us tell bro bhai yaar pls please kitna kitne kitni kaunsa konsa kab hai he ye yeh isme iska batao bata so ok then normal'.split(' '))
const wordsIn = text => text.toLowerCase().replace(/['’]/g, '').match(/[a-z0-9]+/g) ?? []

/** Reads "8,849 m", "around 50k" or "2 lakh" as a number. Null for everything else, like "2 min wait" or "10-20". */
export function numberIn(text, { unit = '', question = '' } = {}) {
  const told = String(text ?? '').normalize('NFKC').toLowerCase().replace(/[०-९]/g, digit => digit.charCodeAt(0) - 0x966).replace(/[’]/g, "'").replace(/[*_`?!]|\p{Extended_Pictographic}|\p{Emoji_Modifier}|[\ufe0f\u200b-\u200f]/gu, ' ')
    .replace(/\s+/g, ' ').trim().replace(BEFORE, '').replace(/[\s.,+]+$/, '').replace(AFTER, '').replace(/(?<=\d)\s?ish$|[\s.,+]+$/, '')
  // How far below zero something is, people write with a minus.
  const said = question.includes('below zero') ? told.replace(/^(?:-|minus)\s*(?=\d)/, '') : told
  if (SMALL.includes(said)) return SMALL.indexOf(said)
  const [, digits, more = ''] = /^(\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?|\.\d+)\s*(.*)$/.exec(said) ?? []
  if (!digits) return null
  const isUnit = word => { const own = unit.toLowerCase(); return !word || word === own || `${word}s` === own || Boolean(SHORT[unit]?.includes(word)) }
  const number = Number(digits.replace(/,/g, '')), [word = '', ...rest] = more.split(' ')
  // "13.8 billion" for something that's counted in billions already.
  const value = isUnit(more) ? number : Object.hasOwn(TIMES, word) && isUnit(rest.join(' ')) ? number * TIMES[word] : NaN
  return value < 1e15 ? value : null
}

/** "206 bones", or a year without a comma in it. */
export const inUnits = (value, { unit = '', isYear = false }, withUnit = true) =>
  `${isYear ? value : value.toLocaleString('en-US', { maximumFractionDigits: 3 })}${withUnit && unit ? ` ${unit}` : ''}`

/** The nearest number gets a point, and two when it's exactly right. When it's a tie, whoever said it first. */
export function judge({ answer }, said) {
  const off = ({ value }) => Math.abs(value - answer), isExact = one => off(one) < 1e-9
  const ranked = said.map((one, at) => ({ ...one, at })).sort((a, b) => (Math.abs(off(a) - off(b)) < 1e-9 ? a.at - b.at : off(a) - off(b)))
  return ranked.map(({ at, ...one }, place) => ({ ...one, isExact: isExact(one), points: place ? 0 : isExact(one) ? 2 : 1 }))
}

/** Questions with a number as the answer. Nobody has to know it, being nearer than the others is enough. No AI. */
export function createClosest({ store = { data: {}, save() {} }, questions = NUMBERS, pick = list => list[randomInt(list.length)], later = setTimeout } = {}) {
  const { data } = store

  function ask({ chat }) {
    const had = data[chat] ?? [], asked = pick(questions.filter(({ question }) => !had.includes(question)))
    data[chat] = [...had, asked.question].slice(-Math.floor(questions.length * REST))
    // Kept, because a question nobody forgot yet is no fun after a restart either.
    try { store.save() } catch (error) { console.error('Could not keep which questions came up:', error.message) }
    return asked
  }
  const race = createRaces({ ask, read: (question, text) => numberIn(text, question), judge, needs: 2, later })

  return {
    race,
    isOn: race.isOn,
    isStarter: race.isStarter,
    stop: race.stop,
    guess: race.guess,
    isGuess: (chat, text) => race.isRunning(chat) && numberIn(text, race.current(chat) ?? undefined) !== null,
    /** Whether someone wants the bot to answer for them. "how much do you love me" is about something else. */
    asksForHelp(chat, text) {
      const { question } = race.current(chat) ?? {}, words = wordsIn(text)
      if (!question || !words.length) return false
      if (/\b(?:answer|ans|jawab|hint)\b/.test(words.join(' '))) return true
      const about = wordsIn(question).filter(word => word.length > 3 && !FILLER.has(word)), left = words.filter(word => !FILLER.has(word))
      return words.some(word => ASKS.test(word)) && (!left.length || left.some(word => about.includes(word)))
    },
    /** Whether a text gives the current answer away. Here a number that's only nearly right wins as well. */
    isSpoiled(chat, text) {
      const { answer, unit, isYear } = race.current(chat) ?? {}
      if (answer === undefined) return false
      const room = isYear ? 2 : answer * 0.03, isNear = number => Math.abs(number - answer) <= room + 1e-9, said = text.toLowerCase().replace(/(?<=\d),(?=\d)/g, '')
      for (const [, digits, more] of said.matchAll(/(?<![\d.])(\d+(?:\.\d+)?)(?!\d|\s*%)\s*([a-z]*)/g)) if (isNear(Number(digits)) || (Object.hasOwn(TIMES, more) && isNear(Number(digits) * TIMES[more]))) return true
      // "no one likes you" gives nothing away, "one time zone" does.
      const word = SMALL[answer]
      return Boolean(word) && new RegExp(`\\b${word}\\s+${(unit || 'x').split(' ')[0].replace(/s$/, '')}|^\\W*(?:it'?s |its )?${word}\\W*$`).test(said)
    }
  }
}
