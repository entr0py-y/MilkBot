import { LINES } from './voice.js'

const DAY = 24 * 60 * 60_000
/** The same problem isn't news again before this. */
const AGAIN = 6 * 60 * 60_000
/** Things that break together go into one message. */
const GATHER = 20_000
const MOST = 100

/** Whether something only failed because the phone or WhatsApp was offline for a moment. */
export const isOffline = error => /connection (?:closed|lost|was lost|terminated)|timed out|aborted due to timeout|fetch failed|socket hang up|ENOTFOUND|ECONNRE|ETIMEDOUT|EAI_AGAIN|ENETUNREACH/i.test(`${error?.message} ${error?.cause?.code ?? ''} ${error?.code ?? ''}`)

/** Whether something only failed because a photo or sticker was deleted on WhatsApp or isn't a real image. */
export const isBadMedia = error => /media re-upload failed.*not_?found|input buffer contains unsupported image format/i.test(String(error?.message ?? error ?? ''))

/** The first line of an error, without the technical wrapping, folders and whatever a link had behind it. */
export function reasonOf(error) {
  const text = String(error?.message ?? error ?? '').trim(), inner = /"message"\s*:\s*"((?:[^"\\]|\\.)+)"/.exec(text)?.[1]
  return (inner ?? text).split(/\\n|\n/)[0].replace(/\?\S+/g, '').replace(/(?:file:\/\/)?(?:\/[\w.@-]+){3,}/g, 'a file').replace(/[*_`~]/g, '').replace(/\s+/g, ' ').slice(0, 140).trim() || 'no reason given'
}

/** What the owner can do about it, when that's known. */
function adviceFor(what, error) {
  const status = error?.status ?? error?.statusCode
  if (error?.code === 'ENOSPC') return LINES.adviceFull
  if (what === 'ai') return status === 429 ? LINES.adviceLimit : status === 401 || status === 403 || /api key/i.test(error?.message ?? '') ? LINES.adviceKey : ''
  return what === 'downloads' ? LINES.adviceDownloads : ''
}

/**
 * Notices what goes wrong and tells the owner in private, once per problem and not every time. The log on the phone is the only other place to see it.
 * `say(text)` returns whether the owner got it. `store` keeps the last day, so /health knows it after a restart too.
 */
export function createTrouble({ store = { data: {}, save() {} }, say = async () => false, now = Date.now, later = setTimeout } = {}) {
  const { data } = store
  // Whatever watches out for problems may not cause any, not even on a full phone.
  const save = () => { try { store.save() } catch { /* It's still in memory. */ } }
  /** One error can pass by in several places on its way up. */
  const counted = new WeakSet()
  data.problems ??= {}
  data.told ??= {}
  /** What the owner still has to hear, by what it's about. */
  const news = new Map()
  let isPlanned = false
  let isSending = false
  const recent = times => times.filter(at => now() - at < DAY)
  const isQuiet = what => now() - (data.told[what] ?? -Infinity) < AGAIN

  async function flush() {
    isPlanned = false
    if (isSending || !news.size) return
    const waiting = [...news].filter(([what]) => !isQuiet(what))
    news.clear()
    if (!waiting.length) return
    isSending = true
    try {
      const notes = waiting.filter(([, { note }]) => note).map(([, { note }]) => note)
      const problems = waiting.filter(([, { note }]) => !note).map(([what, { where, advice }]) => ({ what, where, advice, count: recent(data.problems[what].times).length, reason: data.problems[what].reason }))
      const text = [...notes, ...(problems.length ? [LINES.trouble(problems)] : [])].join('\n\n')
      // Without internet this can't be said right now. It stays for the next time.
      if (await say(text)) { for (const [what] of waiting) data.told[what] = now(); save() }
      else for (const [what, each] of waiting) if (!news.has(what) && !isQuiet(what)) news.set(what, each)
    } finally {
      isSending = false
      // Anything new that arrived while sending goes out once the wait is over.
      if (news.size && !isPlanned) {
        isPlanned = true
        later(() => flush().catch(() => {}), GATHER)?.unref?.()
      }
    }
  }
  function plan(what, each) {
    if (isQuiet(what)) return
    news.set(what, each)
    if (isPlanned || isSending) return
    isPlanned = true
    later(() => flush().catch(() => {}), GATHER)?.unref?.()
  }

  return {
    /** Something went wrong. It's news once it happened `needs` times in a row: people also send broken links and odd files. */
    failed(what, error, { where = '', needs = 1 } = {}) {
      if (counted.has(error)) return
      if (error instanceof Error) counted.add(error)
      const problem = data.problems[what] ??= { times: [], row: 0 }
      Object.assign(problem, { times: [...recent(problem.times), now()].slice(-MOST), row: problem.row + 1, reason: reasonOf(error) })
      save()
      if (problem.row >= needs) plan(what, { where, advice: adviceFor(what, error) })
    },
    worked(what) {
      if (!data.problems[what]?.row) return
      data.problems[what].row = 0
      save()
    },
    /** Something the owner should know that isn't a failure, like a crash the bot came back from. */
    note(what, note) { plan(what, { note }) },
    /** Says what's left from before, now that there is a connection. */
    flush: () => flush().catch(() => {}),
    /** What went wrong in the last day, the latest first, as { what, count, at, reason, isFixed }. */
    list() {
      return Object.entries(data.problems).map(([what, { times, reason, row }]) => ({ what, count: recent(times).length, at: times.at(-1), reason, isFixed: !row }))
        .filter(({ count }) => count).sort((a, b) => b.at - a.at)
    }
  }
}
