import { oneOf, tag } from './fun.js'
import { LINES } from './voice.js'

const MINUTE = 60_000
/** What is sent around midnight, how long before it, and how late it may still come when the bot was away. */
const MOMENTS = [
  { key: 'hour', before: 60 * MINUTE, grace: 10 * MINUTE },
  { key: 'five', before: 5 * MINUTE, grace: 2 * MINUTE },
  { key: 'midnight', before: 0, grace: 45 * MINUTE }
]

/** The moment it is right now, as { key, year }, or null on every normal day. `year` is the new one. By this device's clock. */
export function momentAt(time) {
  // Midnight already belongs to the new year, so both its sides have to be looked at.
  for (const year of [new Date(time).getFullYear(), new Date(time).getFullYear() + 1]) {
    const start = new Date(year, 0, 1).getTime()
    const moment = MOMENTS.find(({ before, grace }) => time >= start - before && time < start - before + grace)
    if (moment) return { key: moment.key, year }
  }
  return null
}

/** Who was best at what in a group. Only people who are still in it, and nothing where nobody did anything. */
export function awardsOf({ chat, people, activity, cards, coins, stones, poke }) {
  const member = ids => people.find(each => each.some(id => ids.includes(id)))
  const first = ranking => ranking.map(each => ({ ...each, person: member(each.ids) })).find(({ person }) => person)
  const talkers = activity.ranking(chat, people), least = talkers.at(-1)?.count ?? 0
  const rich = people.filter(ids => coins.hasPlayed(chat, ids)).map(ids => ({ ids, has: coins.balance(chat, ids) })).sort((a, b) => b.has - a.has)
  const collector = first(cards.ranking(chat)), gem = first(stones.ranking(people)), trainer = first(poke.ranking(chat)), [yapper] = talkers
  const quiet = talkers.slice(1).filter(({ count }) => count === least)
  return [
    yapper?.count && { person: yapper.ids, line: who => LINES.awardYapper(who, yapper.count) },
    collector && { person: collector.person, line: who => LINES.awardCollector(who, collector.unique) },
    rich[0]?.has && { person: rich[0].ids, line: who => LINES.awardRich(who, rich[0].has) },
    gem && { person: gem.person, line: who => LINES.awardStones(who, gem.count) },
    trainer && { person: trainer.person, line: who => LINES.awardTrainer(who, trainer.badges, trainer.level) },
    yapper?.count && quiet.length && { person: oneOf(quiet).ids, line: who => LINES.awardGhost(who) }
  ].filter(Boolean)
}

/** The message at midnight. Without `nameOf` the winners are tagged. */
export function greeting({ year, awards, hero, nameOf }) {
  const show = person => nameOf?.(person) || tag(person[0])
  return {
    text: [LINES.newYear(year), ...(awards.length ? ['', LINES.awards, ...awards.map(({ person, line }) => line(show(person)))] : []), ...(hero ? ['', LINES.newYearHero] : [])].join('\n'),
    ...(!nameOf && { mentions: [...new Set(awards.map(({ person }) => person[0]))] })
  }
}
