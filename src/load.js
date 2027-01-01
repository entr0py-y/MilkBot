import { performance } from 'node:perf_hooks'

/** How often it looks at how busy the program is, and how many of those looks count. */
const LOOK_MS = 5000, LOOKS = 3
/** How long an answer says something about now. */
const RECENT_MS = 2 * 60_000
/** From here on it's as full as it gets: this many people waiting, the first of them this long, or answers taking this long. */
const MANY = 12, LONG_WAIT_MS = 15_000, SLOW_MS = 12_000
/** An answer that asks the AI takes about this long on a quiet day. */
const NORMAL_MS = 3000

/** With this many things being converted at once, the phone has no more to give. */
const FULL_JOBS = 3

/** Keeps count of the converter, which runs as a program of its own. `total` is the milliseconds of all its jobs so far. */
export function createCounter(now = () => performance.now()) {
  let running = 0, total = 0, since = now()
  const add = () => { const at = now(); total += running * (at - since); since = at }
  return {
    /** Counts a job until its promise is over. */
    count(job) { add(); running++; return job.finally(() => { add(); running-- }) },
    read() { add(); return { running, total } }
  }
}
export const converter = createCounter()

const percent = share => Math.round(Math.min(1, Math.max(0, share || 0)) * 100)

/**
 * How loaded the bot is right now, for the mod page. Whatever is fullest counts, because everything waits for that:
 * `waiting` people, slow `answers`, the work the phone does (`processing`), or `sending`, where it holds back so WhatsApp doesn't ban it.
 * `fullness()` is how much of what it may send is used up, from 0 to 1.
 */
export function createLoad({ fullness = () => 0, now = () => performance.now(), utilization = before => performance.eventLoopUtilization(before), cpu = () => { const { user, system } = process.cpuUsage(); return (user + system) / 1000 }, converting = () => converter.read() } = {}) {
  const jobs = new Set()
  let answers = [], looks = [], last = utilization()
  let before = { at: now(), cpu: cpu(), jobs: converting().total }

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
    /**
     * One look at how busy it was since the last one: the program's own thread, or everything it keeps the processor busy with.
     * That's the time on all its threads, where pictures are drawn, plus the converter's jobs, which run outside it.
     */
    look() {
      const at = utilization()
      const after = { at: now(), cpu: cpu(), jobs: converting().total }, passed = after.at - before.at
      const work = passed > 0 ? (after.cpu - before.cpu + after.jobs - before.jobs) / passed / FULL_JOBS : 0
      looks = [...looks, Math.max(utilization(last).utilization, work)].slice(-LOOKS)
      last = at; before = after
    },
    start() { setInterval(() => this.look(), LOOK_MS).unref(); return this },
    now() {
      const waiting = [...jobs].filter(({ isWaiting }) => isWaiting), longest = Math.max(0, ...waiting.map(({ at }) => now() - at))
      const recent = answers.filter(({ at }) => now() - at < RECENT_MS), took = recent.length ? recent.reduce((sum, each) => sum + each.took, 0) / recent.length : null
      const parts = {
        waiting: percent(Math.max(waiting.length / MANY, longest / LONG_WAIT_MS)),
        answers: percent(took === null ? 0 : (took - NORMAL_MS) / (SLOW_MS - NORMAL_MS)),
        // What runs right now counts at once, without waiting for the next look.
        processing: percent(Math.max(looks.reduce((sum, look) => sum + Math.min(1, look), 0) / (looks.length || 1), converting().running / FULL_JOBS)),
        sending: percent(fullness())
      }
      const [cause, level] = Object.entries(parts).reduce((most, part) => part[1] > most[1] ? part : most)
      return { level, cause, waiting: waiting.length, working: jobs.size - waiting.length, answerMs: took === null ? null : Math.round(took), processing: parts.processing, sending: parts.sending }
    }
  }
}
