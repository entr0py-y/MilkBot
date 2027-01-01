import { performance } from 'node:perf_hooks'

/** How often it looks at how busy the program is, and how many of those looks count. */
const LOOK_MS = 5000, LOOKS = 3
/** How long an answer says something about now. */
const RECENT_MS = 2 * 60_000
/** From here on it's as full as it gets: this many people waiting, the first of them this long, or answers taking this long. */
const MANY = 12, LONG_WAIT_MS = 15_000, SLOW_MS = 12_000
/** An answer that asks the AI takes about this long on a quiet day. */
const NORMAL_MS = 3000

const percent = share => Math.round(Math.min(1, Math.max(0, share || 0)) * 100)

/**
 * How loaded the bot is right now, for the mod page. Whatever is fullest counts, because everything waits for that:
 * `waiting` people, slow `answers`, the program itself (`processing`), or `sending`, where it holds back so WhatsApp doesn't ban it.
 * `fullness()` is how much of what it may send is used up, from 0 to 1.
 */
export function createLoad({ fullness = () => 0, now = () => performance.now(), utilization = before => performance.eventLoopUtilization(before) } = {}) {
  const jobs = new Set()
  let answers = [], looks = [], last = utilization()

  return {
    /** Someone asked for something. Downloads are slow on any day, so with `isSlow` how long it takes says nothing. */
    enter({ isSlow = false } = {}) {
      const job = { at: now(), isWaiting: true }
      jobs.add(job)
      return {
        begin() { job.isWaiting = false },
        end() {
          if (!jobs.delete(job) || isSlow) return
          answers = [...answers.filter(({ at }) => now() - at < RECENT_MS), { at: now(), took: now() - job.at }].slice(-50)
        }
      }
    },
    /** One look at how busy the program was since the last one. */
    look() {
      const at = utilization()
      looks = [...looks, utilization(last).utilization].slice(-LOOKS)
      last = at
    },
    start() { setInterval(() => this.look(), LOOK_MS).unref(); return this },
    now() {
      const waiting = [...jobs].filter(({ isWaiting }) => isWaiting), longest = Math.max(0, ...waiting.map(({ at }) => now() - at))
      const recent = answers.filter(({ at }) => now() - at < RECENT_MS), took = recent.length ? recent.reduce((sum, each) => sum + each.took, 0) / recent.length : null
      const parts = {
        waiting: percent(Math.max(waiting.length / MANY, longest / LONG_WAIT_MS)),
        answers: percent(took === null ? 0 : (took - NORMAL_MS) / (SLOW_MS - NORMAL_MS)),
        processing: percent(looks.reduce((sum, look) => sum + look, 0) / (looks.length || 1)),
        sending: percent(fullness())
      }
      const [cause, level] = Object.entries(parts).reduce((most, part) => part[1] > most[1] ? part : most)
      return { level, cause, waiting: waiting.length, working: jobs.size - waiting.length, answerMs: took === null ? null : Math.round(took), processing: parts.processing, sending: parts.sending }
    }
  }
}
