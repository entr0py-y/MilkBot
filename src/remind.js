import { readDay } from './birthday.js'
import { tag } from './fun.js'
import { LINES } from './voice.js'

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR
/** How many someone can have waiting in one chat, how far ahead, and how long the text may be. */
export const MOST_REMINDERS = 10
const FURTHEST = 366 * DAY, LONGEST = 300
/** Later than this, it says that it's late. */
const LATE = 5 * MINUTE
/** A reminder that can't be sent is tried again every minute, but not forever. */
const MOST_TRIES = 5

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)'
const END = '(?![\\p{L}\\p{N}])'
const at = pattern => new RegExp(`^(?:${pattern})${END}[\\s,]*`, 'iu')
// "1h30m" has no space in it, so a number may follow.
const AMOUNT = new RegExp('^(\\d{1,4}(?:\\.\\d{1,2})?|an?|half(?: an?)?)\\s*(m|mins?|minutes?|h|hrs?|hours?|d|days?|w|weeks?)(?!\\p{L})[\\s,]*', 'iu')
const CLOCK = at('(?:(?:at|by|@)\\s*)?(?:(\\d{1,2})(?:[:.](\\d{2}))?\\s*([ap])\\.?m|(\\d{1,2}):(\\d{2})(?:\\s*baje)?|(noon|midnight)|(\\d{1,2})\\s*baje)')
/** "at 8" is a time, but only right behind the "at". */
const BARE = at('(?:at|by)\\s+(\\d{1,2})')
const NAMED_DAY = at('(?:on\\s+)?(?:(today|aaj|tonight)|(tomorrow|tmrw|tmr|kal)|(day after tomorrow|parso)|(?:(?:this|next|coming)\\s+)?(sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:day)?)')
const DATE = at(`(?:on\\s+)?(?:the\\s+)?(\\d{1,2}(?:st|nd|rd|th)?(?:\\s+of)?\\s+${MONTH}|${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?)(?:,?\\s+(20\\d\\d))?`)
/** Which part of the day, with when that is if nobody says it closer. */
const PART = at('(?:(?:in the|at)\\s+)?(?:(subah|morning)|(dopahar|afternoon)|(shaam|sham|evening)|(raat|night))(?:\\s+(?:ko|me|mein))?')
const SHORT_DATE = at('(?:on\\s+)?(\\d{1,2}\\/\\d{1,2})(?:\\/(20\\d\\d))?')

const lengthOf = unit => /^m/i.test(unit) ? MINUTE : /^h/i.test(unit) ? HOUR : /^d/i.test(unit) ? DAY : 7 * DAY
const numberOf = word => /^half/i.test(word) ? 0.5 : /^an?$/i.test(word) ? 1 : Number(word)

/** Reads a time from the start of a text: { at, rest }, { error: 'past' }, or null when there is none. In the phone's time. */
function readFrom(text, now) {
  let rest = text
  const take = pattern => {
    const found = pattern.exec(rest)
    if (found) rest = rest.slice(found[0].length)
    return found
  }

  /** The time of day, as { options }: minutes since midnight, in the order they'd be meant. `isOpen` when it could be either half of the day. */
  const readClock = () => {
    const before = rest, found = take(CLOCK), bare = found ? null : take(BARE)
    if (!found && !bare) return null
    const [, hour, minutes = '0', half, plainHour, plainMinutes, word, baje] = found ?? []
    const undo = () => { rest = before; return null }
    if (word) return { options: [/^n/i.test(word) ? 12 * 60 : 24 * 60] }
    if (half) {
      if (Number(hour) < 1 || Number(hour) > 12 || Number(minutes) > 59) return undo()
      return { options: [(Number(hour) % 12 + (/p/i.test(half) ? 12 : 0)) * 60 + Number(minutes)] }
    }
    const raw = plainHour ?? baje ?? bare[1], h = Number(raw), m = Number(plainMinutes ?? 0)
    if (h > 23 || m > 59) return undo()
    // "18:30" and "08:30" say it all. "8:30" could be either half of the day.
    if (h > 12 || h === 0 || raw.startsWith('0')) return { options: [h * 60 + m] }
    const morning = h % 12 * 60 + m, evening = morning + 12 * 60
    return { options: h >= 7 && h < 12 ? [morning, evening] : [evening, morning], isOpen: true }
  }
  const readPart = () => {
    const [, morning, noon, evening, night] = take(PART) ?? []
    return morning ? 'morning' : noon ? 'afternoon' : evening ? 'evening' : night ? 'night' : ''
  }

  const readDate = () => {
    const today = new Date(now), day = ahead => new Date(today.getFullYear(), today.getMonth(), today.getDate() + ahead)
    const named = take(NAMED_DAY)
    if (named) {
      const [, isToday, isTomorrow, isAfter, weekday] = named
      if (isToday) return { date: day(0), isToday: true, part: /tonight/i.test(isToday) ? 'night' : '' }
      if (isTomorrow || isAfter) return { date: day(isTomorrow ? 1 : 2) }
      const ahead = (WEEKDAYS.findIndex(name => name.startsWith(weekday.toLowerCase().slice(0, 3))) - today.getDay() + 7) % 7
      // "sun cream" isn't about sunday, so the ones that are words too need a time with them.
      return { date: day(ahead), again: () => day(ahead + 7), isShort: /^(?:on\s+)?(?:sun|sat)[\s,]*$/i.test(named[0]) }
    }
    const before = rest, written = take(DATE), short = written ? null : take(SHORT_DATE), [, said, year] = written ?? short ?? []
    const value = said && readDay(said)
    if (!value) { rest = before; return null }
    const [month, date] = value.split('-').map(Number), inYear = y => new Date(y, month - 1, date)
    const first = inYear(Number(year ?? today.getFullYear()))
    return {
      date: first, isShort: Boolean(short),
      // A day that's over means next year's. Today doesn't, only the time was wrong.
      ...(!year && first < day(0) && { again: () => inYear(today.getFullYear() + 1) })
    }
  }

  /** That time on that day. Set by the clock and not added up, so it's right on days that are longer or shorter too. */
  const on = (date, minutes) => new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, minutes).getTime()
  const done = time => ({ at: time, rest: rest.trim() })

  take(/^(?:me|mujhe)\s+/i)
  const start = rest
  take(/^(?:in|after)\s+/i)
  let length = 0, days = 0
  for (let found; (found = take(AMOUNT));) {
    const [, amount, unit] = found, isLong = lengthOf(unit) >= DAY && Number.isInteger(numberOf(amount))
    if (isLong) days += numberOf(amount) * lengthOf(unit) / DAY
    else length += numberOf(amount) * lengthOf(unit)
    if (AMOUNT.test(rest.replace(/^and\s+/i, ''))) take(/^and\s+/i)
  }
  if (length || days) {
    take(/^(?:baad|mein|me|later|from now)\s+/i)
    const base = new Date(now)
    base.setDate(base.getDate() + days)
    // "in 2 days at 9am"
    const clock = days && !length ? readClock() : null
    return done(clock ? on(base, clock.options[0]) : base.getTime() + length)
  }
  rest = start

  let date = readDate(), part = date ? date.part || readPart() : '', clock = readClock()
  // "8 baje raat ko" and "at 8 tonight"
  if (clock?.isOpen && !part) part = readPart()
  if (!date && clock) { date = readDate(); part ||= date?.part || (date && clock.isOpen ? readPart() : '') }
  if (!date && !clock) return null
  // "1/2 cup sugar" is no date.
  if (!clock && !part && (date.isShort || date.isToday)) return null
  let options = clock?.options ?? [{ morning: 9, afternoon: 14, evening: 18, night: 21 }[part] * 60 || 9 * 60]
  if (part) {
    // The same time on a clock face, in the half of the day they mean. 1 at night is already the next day.
    const face = Math.min(...options) % (12 * 60)
    options = [part === 'morning' ? face : part === 'night' && face < 5 * 60 ? face + 24 * 60 : face + 12 * 60]
  }
  const upcoming = day => (day.getTime() === new Date(now).setHours(0, 0, 0, 0) ? [...options].sort((a, b) => a - b) : options).map(minutes => on(day, minutes)).find(time => time > now)
  if (!date) {
    const today = new Date(now)
    return done(upcoming(new Date(today.getFullYear(), today.getMonth(), today.getDate())) ?? on(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1), Math.min(...options)))
  }
  const time = upcoming(date.date) ?? (date.again ? upcoming(date.again()) : undefined)
  return time === undefined ? { error: 'past' } : done(time)
}

/**
 * Reads "8pm book tickets", "2h", "tomorrow 9am exam" or "book tickets at 8pm" into { at, what }.
 * { error: 'past' | 'far' } when that time doesn't work, and null when there's no time in it.
 */
export function readReminder(text, now = Date.now()) {
  const said = text.replace(/\s+/g, ' ').trim()
  let found = readFrom(said, now), what = found?.rest ?? ''
  if (!found) {
    // The time can also come last, but then nothing may follow it.
    for (const { index } of said.matchAll(/(?<=\s)\S/g)) {
      const late = readFrom(said.slice(index), now)
      if (!late || (late.rest && !/^[.!?]+$/.test(late.rest))) continue
      found = late
      what = said.slice(0, index)
      break
    }
  }
  if (!found) return null
  if (found.error) return { error: found.error }
  if (found.at - now > FURTHEST) return { error: 'far' }
  if (found.at - now < 1000) return { error: 'past' }
  return { at: found.at, what: what.replace(/^(?:me\s+)?(?:to|that|ki|about|[-:,.])\s+/i, '').replace(/^me\s+to\s+/i, '').replace(/^[.!?,:-]+$/, '').trim() }
}

/** "8:00 pm", with "today", "tomorrow" or the date in front of it. */
export function whenOf(time, now = Date.now()) {
  const date = new Date(time), midnight = at => new Date(at).setHours(0, 0, 0, 0)
  const days = Math.round((midnight(time) - midnight(now)) / DAY)
  const clock = `${date.getHours() % 12 || 12}:${String(date.getMinutes()).padStart(2, '0')} ${date.getHours() < 12 ? 'am' : 'pm'}`
  const day = days === 0 ? 'today' : days === 1 ? 'tomorrow' : date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...(days > 300 && { year: 'numeric' }) }).replace(',', '').toLowerCase()
  return `${day} ${clock}`
}

/**
 * Reminders of every chat, kept over a restart. Of a message someone replied to only its id is kept, never what it says.
 */
export function createReminders({ store, now = Date.now }) {
  const { data } = store
  data.list ??= []
  const same = (one, other) => one.some(id => other.includes(id))
  const drop = gone => {
    const before = data.list.length
    data.list = data.list.filter(entry => !gone(entry))
    if (data.list.length !== before) store.save()
    return before - data.list.length
  }

  return {
    /** Someone's own in a chat, the next one first. */
    of: (chat, ids) => data.list.filter(entry => entry.chat === chat && same(entry.ids, ids)).sort((a, b) => a.at - b.at),
    /** Returns false when they have too many already. */
    add({ chat, ids, at, what, about = [], quoted = null }) {
      if (this.of(chat, ids).length >= MOST_REMINDERS) return false
      data.list.push({ chat, ids: [...ids], at, what: [...what].slice(0, LONGEST).join(''), about, quoted })
      store.save()
      return true
    },
    remove(entry) { return drop(each => each === entry) > 0 },
    /** Forgets everything from one chat. */
    drop: chat => drop(entry => entry.chat === chat),
    /** What should go out now. One that just failed waits a minute. */
    due: () => data.list.filter(({ at, retryAt = 0 }) => Math.max(at, retryAt) <= now()).sort((a, b) => a.at - b.at),
    failed(entry) {
      entry.tries = (entry.tries ?? 0) + 1
      if (entry.tries >= MOST_TRIES) return this.remove(entry)
      entry.retryAt = now() + MINUTE
      store.save()
    },
    /** The message for one that's due. */
    message({ chat, ids, at, what, about }) {
      // In a private chat there's nobody else to tell apart.
      const isGroup = chat.endsWith('@g.us'), who = [...(isGroup ? [ids[0]] : []), ...about.filter(id => !ids.includes(id))]
      const late = now() - at > LATE ? `\n${LINES.remindLate(whenOf(at, now()))}` : ''
      return { text: `${LINES.reminding(isGroup ? tag(ids[0]) : '', what)}${late}`, mentions: who }
    }
  }
}

/** /remind: sets one, lists yours, or takes one back. */
export function remindCommands({ request, args, word, chatId, say, send, chat, reminders, now = Date.now }) {
  const { sender, targets = [], quotedKey } = request
  return {
    async remind() {
      if (!reminders || !sender.length) return say(LINES.failed)
      const mine = reminders.of(chatId, sender), said = args.trim()
      if (/^(?:list|all|show)$/i.test(said) || (!said && (mine.length || word === 'reminders'))) {
        return say(mine.length ? LINES.remindList(mine.map(({ at, what, quoted }) => ({ when: whenOf(at, now()), what: what || (quoted ? 'the message you replied to' : 'no text') }))) : LINES.remindNone)
      }
      const [, cancels, which] = /^(cancel|delete|remove|stop|off)(?:\s+#?(\d+|all))?$/i.exec(said) ?? []
      if (cancels) {
        if (!mine.length) return say(LINES.remindNone)
        if (/^all$/i.test(which)) { for (const entry of mine) reminders.remove(entry); return say(LINES.remindGoneAll(mine.length)) }
        const entry = which ? mine[Number(which) - 1] : mine.length === 1 ? mine[0] : null
        if (!entry) return say(LINES.remindWhich)
        reminders.remove(entry)
        return say(LINES.remindGone(whenOf(entry.at, now())))
      }
      // A tag in front of the time belongs to what it's about.
      const [, tags = '', rest] = /^((?:@\d+\s*)*)(.*)$/s.exec(said)
      const found = readReminder(rest, now())
      if (!found) return say(LINES.remindHow)
      if (found.error) return say(found.error === 'far' ? LINES.remindFar : LINES.remindPast)
      const what = `${tags}${found.what}`.replace(/\s+/g, ' ').trim()
      const about = targets.filter(id => what.includes(tag(id)))
      const quoted = quotedKey ? { id: quotedKey.id, fromMe: Boolean(quotedKey.fromMe), participant: quotedKey.participant } : null
      if (!reminders.add({ chat: chatId, ids: sender, at: found.at, what, about, quoted })) return say(LINES.remindFull(MOST_REMINDERS))
      await say(LINES.remindSet(whenOf(found.at, now())))
    }
  }
}
