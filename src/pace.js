/**
 * How fast the bot sends. WhatsApp bans numbers that send like a machine, and doesn't say where the line is. So a few quick answers go out at once
 * (`burst`), and after that there's one per `every` milliseconds. A break is over when `room` of them fit again.
 */
const IN_CHAT = { every: 1500, burst: 10, room: 5 }
const TOGETHER = { every: 1500, burst: 15, room: 5 }
/** For a whole evening: 500 in stock, and 720 more per hour. */
const FOR_LONG = { every: 5000, burst: 500, room: 60 }
/** With more people than this waiting for an answer in one chat, the last one would get it much too late. */
const MOST_WAITING = 10
const FEW_WAITING = 3
const TOO_LONG = 4000
const MINUTE = 60_000

function createLine({ every, burst, room }) {
  /** When the next one would be due if they were spread evenly. */
  let due = 0
  /** How long until this many can go at once. */
  const until = (count, at) => Math.max(0, due - (burst - count) * every - at)
  return {
    wait: at => until(1, at),
    /** Takes a place in the line, and returns how long it is until it's their turn. */
    take(at) { const wait = until(1, at); due = Math.max(due, at) + every; return wait },
    rest: at => until(room, at),
    /** Leaves nothing in stock for a moment to come, so from there on they go one by one. */
    drain(at) { due = Math.max(due, at + (burst - 1) * every) },
    isEmpty: at => due <= at,
    /** How much of the stock is used up, from 0 to 1. At 1 everything waits. */
    used: at => Math.min(1, Math.max(0, due - at) / (every * burst))
  }
}

/**
 * `later(act, ms)` does something after a while. `now` only ever goes forward: phones correct their clock, and an hour back
 * would mean an hour of silence.
 */
export function createPace({ now = () => performance.now(), later = setTimeout, inChat = IN_CHAT, together = TOGETHER, forLong = FOR_LONG } = {}) {
  const chats = new Map(), all = createLine(together), long = createLine(forLong)
  /** How many people wait for an answer in each chat. */
  const waiting = new Map()
  /** When the break of each chat is over. */
  const breaks = new Map()
  let pausedUntil = 0
  /** How many messages went out in each minute of the last day. */
  let sent = []
  const lineOf = chat => {
    if (chats.size > 200) for (const [other, line] of chats) if (line.isEmpty(now())) chats.delete(other)
    if (!chats.has(chat)) chats.set(chat, createLine(inChat))
    return chats.get(chat)
  }
  const sleep = ms => ms > 0 ? new Promise(resolve => { later(resolve, ms) }) : null

  return {
    /** Waits until one more message may go to a chat. With `isUrgent` it goes right away, and still counts. */
    async turn(chat, { isUrgent = false } = {}) {
      const own = lineOf(chat).take(now())
      // A chat that has to wait for itself only joins the others after that, so it doesn't hold them up.
      if (!isUrgent) await sleep(own)
      const shared = Math.max(all.take(now()), long.take(now()))
      if (!isUrgent) await sleep(shared)
      // Everything that waited would go out in the same second otherwise, right after WhatsApp said that it's too much.
      while (pausedUntil > now()) await sleep(Math.max(pausedUntil - now(), all.take(now())))
      const minute = Math.floor(now() / MINUTE)
      if (sent.at(-1)?.minute === minute) sent.at(-1).count++
      else sent = [...sent.filter(each => each.minute > minute - 24 * 60), { minute, count: 1 }]
    },
    /** Someone waits for an answer from now on. Returns what to call when they have it. */
    enter(chat) {
      waiting.set(chat, (waiting.get(chat) ?? 0) + 1)
      return () => { const left = waiting.get(chat) - 1; if (left) waiting.set(chat, left); else waiting.delete(chat) }
    },
    /** How long a chat should take a break, in milliseconds, or 0. Once it needs one, that lasts until several messages fit again. */
    breakFor(chat) {
      const at = now(), queue = waiting.get(chat) ?? 0
      // One that was over long ago says nothing about now.
      if (breaks.get(chat) <= at) breaks.delete(chat)
      if (queue >= MOST_WAITING || [all, long].some(line => line.wait(at) > TOO_LONG)) breaks.set(chat, at)
      const rest = breaks.has(chat) ? Math.max((queue - FEW_WAITING) * inChat.every, lineOf(chat).rest(at), all.rest(at), long.rest(at)) : 0
      if (rest > 0) breaks.set(chat, at + rest)
      else breaks.delete(chat)
      return Math.max(rest, pausedUntil - at, 0)
    },
    /** Sends nothing at all for a while, because WhatsApp said that it's too much. */
    pause(ms) { pausedUntil = Math.max(pausedUntil, now() + ms); all.drain(pausedUntil) },
    isPaused: () => pausedUntil > now(),
    /** How close it is to having to hold back, from 0 to 1. */
    fullness: () => pausedUntil > now() ? 1 : Math.max(all.used(now()), long.used(now())),
    /** Whether it was too much for a whole evening, and not just for a minute. */
    isWornOut: () => long.wait(now()) > TOO_LONG,
    /** How many messages went out in the last minutes. */
    sentIn: minutes => sent.filter(({ minute }) => minute > Math.floor(now() / MINUTE) - minutes).reduce((sum, { count }) => sum + count, 0)
  }
}

/** Whether WhatsApp refused something because there was too much of it. */
export const isTooMuch = error => error?.data === 429 || error?.output?.statusCode === 429 || /rate-overlimit/i.test(error?.message ?? '')
