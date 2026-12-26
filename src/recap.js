import { oneOf, tag } from './fun.js'
import { LINES } from './voice.js'

const MIN_MESSAGES = 30
const MIN_PEOPLE = 3

/** Sunday evening on this device's clock. Late enough for a bot that was off at 8 to still make it. */
export function isRecapTime(time) {
  const date = new Date(time)
  return date.getDay() === 0 && date.getHours() >= 20 && date.getHours() < 23
}

export const shortDate = day => new Date(`${day}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }).toUpperCase()

/** The week in one message, or null when too little happened to be worth one. */
export function buildRecap({ chat, people, activity, coins }) {
  const ranking = activity.ranking(chat, people)
  const total = ranking.reduce((sum, { count }) => sum + count, 0)
  if (total < MIN_MESSAGES || ranking.filter(({ count }) => count).length < MIN_PEOPLE) return null
  const [top] = ranking
  const least = ranking.at(-1).count
  const ghost = oneOf(ranking.slice(1).filter(({ count }) => count === least))
  const richest = people.filter(ids => coins.hasPlayed(chat, ids)).map(ids => ({ ids, has: coins.balance(chat, ids) })).sort((a, b) => b.has - a.has)[0]
  const since = activity.since(chat)
  return {
    text: [
      LINES.recapTitle(since && shortDate(since)),
      LINES.recapTop(tag(top.ids[0]), top.count),
      ...(richest?.has ? [LINES.recapRich(tag(richest.ids[0]), richest.has)] : []),
      LINES.recapGhost(tag(ghost.ids[0]), ghost.count),
      '',
      LINES.recapTotal(total)
    ].join('\n'),
    mentions: [...new Set([top.ids[0], ...(richest?.has ? [richest.ids[0]] : []), ghost.ids[0]])]
  }
}
