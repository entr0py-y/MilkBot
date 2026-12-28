import { pictured } from './board.js'
import { tag } from './fun.js'
import { LINES } from './voice.js'

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
/** How many of the next ones /bday lists. */
const LISTED = 5
/** Not before people are up, and not when they're asleep again. */
const [FROM, UNTIL] = [9, 22]

/** Reads "14 march", "march 14th" or "14/3", day first, as "03-14". Null when it's no day of the year. A year is left out. */
export function readDay(text) {
  const said = text.toLowerCase().replace(/(\d)(?:st|nd|rd|th)\b/g, '$1').replace(/\bof\b|,/g, ' ').replace(/\s+/g, ' ').trim()
  const [, day, month] = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-]\d{2,4})?$/.exec(said) ?? []
  let found = day ? [Number(day), Number(month)] : null
  if (!found) {
    const [, first, word, second] = /^(?:(\d{1,2}) ?)?([a-z]{3,})(?: ?(\d{1,2}))?(?: \d{4})?$/.exec(said) ?? []
    const at = word ? MONTHS.findIndex(name => name.startsWith(word) || (word === 'sept' && name === 'september')) : -1
    if (at >= 0 && Boolean(first) !== Boolean(second)) found = [Number(first ?? second), at + 1]
  }
  if (!found) return null
  const [d, m] = found
  return m >= 1 && m <= 12 && d >= 1 && d <= DAYS[m - 1] ? `${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null
}

export const dayName = value => { const [month, day] = value.split('-').map(Number); return `${day} ${MONTHS[month - 1]}` }

/** How many days from `now` to the next one. Someone born on 29 February has it on the 28th in other years. */
export function daysUntil(value, now) {
  const [month, day] = value.split('-').map(Number), today = new Date(now)
  today.setHours(0, 0, 0, 0)
  const inYear = year => new Date(year, month - 1, month === 2 && day === 29 && new Date(year, 1, 29).getMonth() !== 1 ? 28 : day)
  let next = inYear(today.getFullYear())
  if (next < today) next = inYear(today.getFullYear() + 1)
  return Math.round((next - today) / 86_400_000)
}

export const isWishingTime = now => { const hour = new Date(now).getHours(); return hour >= FROM && hour < UNTIL }

/** Whose birthday it is among the people of a group and hasn't been wished there this year. */
export const dueIn = ({ chat, members, people, now }) => members.filter(ids => {
  const value = people.birthdayOf(ids)
  return value && daysUntil(value, now) === 0 && !people.wasWished(chat, ids, new Date(now).getFullYear())
})

/** The wish, with its card. */
export const wish = ({ ids, name, draw }) => pictured({ text: LINES.bdayWish(tag(ids[0])), mentions: [ids[0]] }, draw, { kind: 'bday', ids, names: [name] })

/** /bday: says when yours is, and lists the next ones. */
export function birthdayCommands({ request, args, chatId, say, send, chat, activity, people, now = Date.now }) {
  const { sender, targets = [], isOwner, name = '' } = request
  return {
    async bday() {
      if (!chat.isGroup) return say(LINES.groupsOnly)
      const group = await chat.group(), idsOf = id => group.people.find(ids => ids.includes(id))
      const nameOf = ids => activity.nameOf(chatId, ids) || people.nameOf(ids)
      const said = args.replace(/@\S+/g, ' ').replace(/\s+/g, ' ').trim()
      const them = targets.length ? idsOf(targets[0]) : idsOf(sender[0]) ?? sender
      if (!them) return say(LINES.coinsNobody)
      const isMine = them.some(id => sender.includes(id))
      if (!said) {
        if (targets.length) {
          const value = people.birthdayOf(them)
          return say(value ? LINES.bdayOf(nameOf(them) || 'their', dayName(value)) : LINES.bdayUnknown)
        }
        const coming = group.people.map(ids => ({ ids, value: people.birthdayOf(ids) })).filter(({ value }) => value)
          .map(each => ({ ...each, days: daysUntil(each.value, now()) })).sort((a, b) => a.days - b.days).slice(0, LISTED)
        if (!coming.length) return say(LINES.bdayNone)
        const mentions = []
        const rows = coming.map(({ ids, value, days }) => `🎂 ${nameOf(ids) || (mentions.push(ids[0]), tag(ids[0]))}: *${dayName(value)}* (${LINES.bdayIn(days)})`)
        return send({ text: [LINES.bdayTitle, ...rows, '', LINES.bdayHow].join('\n'), mentions })
      }
      // Nobody else gets to move someone's birthday around.
      if (!isMine && !isOwner && !group.isAdmin(sender)) return say(LINES.adminsOnly)
      if (/^(?:off|remove|delete)$/i.test(said)) {
        people.setBirthday(them, '', null)
        return say(LINES.bdayOff)
      }
      const value = readDay(said)
      if (!value) return say(LINES.bdayHow)
      people.setBirthday(them, isMine ? name.replace(/[*_~`]/g, '').trim() : nameOf(them), value)
      await say(LINES.bdaySet(isMine ? 'your' : `${nameOf(them) || 'their'}'s`, dayName(value)))
    }
  }
}
