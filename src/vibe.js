import { randomBytes } from 'node:crypto'
import { createPost } from './portal.js'
import { LINES } from './voice.js'

const MINUTE = 60_000
/** Requests that wait for an answer at the same time. */
export const MOST_OPEN = 3
/** Without a word from the computer for this long, it's probably closed. */
export const QUIET_MS = 4 * MINUTE
/** T3 Code holds a request for 12 hours while the computer is off. After that nothing comes anymore. */
export const KEEP_MS = 13 * 60 * MINUTE
/** A push can take a moment to show up at GitHub. */
const TRIES = 5

/**
 * /vibecode: the owner writes what the bot should be able to do, and an agent in T3 Code on their computer builds it.
 * The live site carries it there and back, because neither side can reach the other. It's only asked for news while something is open.
 * `say(chat, text)` sends a message, and `update()` installs the newest version and returns { result, why }: 'installed', 'none', 'busy' or 'failed', and what to say about it.
 * Which chat a request came from never leaves this phone.
 */
export function createVibe({ url = '', token = '', store = { data: {}, save() {} }, say, update, current = () => '', post = createPost(), later = setTimeout, now = Date.now }) {
  const isOn = Boolean(url && token), page = isOn ? new URL('/api/vibe', url).href : ''
  const jobs = store.data.jobs ??= []
  let isRunning = false
  const close = job => { const at = jobs.indexOf(job); if (at >= 0) jobs.splice(at, 1); store.save() }
  const tell = (job, text) => Promise.resolve(say(job.chat, text)).catch(error => console.error('Could not send a message:', error.message))

  /** Installs what was built. The restart comes right after, so the job stays in the store until the bot is back. */
  async function install(job, tries = 0) {
    if (!jobs.includes(job)) return
    if (current() === job.sha) { close(job); return tell(job, LINES.vibeLive) }
    const { result, why } = await update()
    if (result === 'installed') return
    if (result === 'failed') { close(job); return tell(job, why) }
    if (tries >= TRIES) { close(job); return tell(job, LINES.vibeStuck) }
    later(() => install(job, tries + 1).catch(() => null), MINUTE)?.unref?.()
  }

  async function heard({ id, kind, text, sha }) {
    const job = jobs.find(job => job.id === id)
    if (!job) return
    job.isHeard = true
    if (kind === 'done' && sha) {
      Object.assign(job, { state: 'updating', sha })
      store.save()
      await tell(job, LINES.vibeDone(text))
      return install(job)
    }
    if (kind === 'done' || kind === 'fail' || kind === 'ask') close(job)
    else store.save()
    await tell(job, { eta: LINES.vibeEta, ask: LINES.vibeAsk, done: LINES.vibeOver, fail: LINES.vibeFail }[kind]?.(text) ?? text)
  }

  /** Fetches the news once, and looks after requests nobody answered. */
  async function tick() {
    const { news = [] } = await post(page, token, { do: 'news' })
    for (const each of news) await heard(each)
    for (const job of [...jobs]) {
      if (now() - job.at > KEEP_MS) { close(job); if (!job.isHeard) await tell(job, LINES.vibeGone) }
      else if (!job.isHeard && !job.isWarned && now() - job.at > QUIET_MS) { job.isWarned = true; store.save(); await tell(job, LINES.vibeQuiet) }
    }
  }
  const pace = () => { const age = now() - Math.max(...jobs.map(({ at }) => at)); return age < 10 * MINUTE ? 10_000 : age < 60 * MINUTE ? 20_000 : MINUTE }
  function run() {
    if (!isOn || isRunning || !jobs.length) return
    isRunning = true
    later(async () => {
      try { await tick() } catch { /* Without internet it asks again later. */ }
      isRunning = false
      run()
    }, pace())?.unref?.()
  }

  return {
    isOn, tick,
    start: run,
    /** Sends a request off. Returns what to answer. */
    async send(chat, prompt) {
      if (!isOn) return LINES.vibeOff
      if (prompt.length > 4000) return LINES.vibeLong
      if (jobs.length >= MOST_OPEN) return LINES.vibeFull(MOST_OPEN)
      const job = { id: randomBytes(18).toString('base64url'), chat, at: now() }
      // Kept first, so an answer is never for something unknown.
      jobs.push(job)
      store.save()
      try { await post(page, token, { do: 'send', id: job.id, prompt }) } catch (error) {
        console.error('/vibecode failed:', error.message)
        close(job)
        return LINES.vibeUnsent
      }
      run()
      return LINES.vibeSent
    },
    /** Called once the bot is back from an update. Tells the chats that waited for it, and returns them. */
    landed({ worked, title }) {
      const waited = jobs.filter(({ state }) => state === 'updating')
      for (const job of waited) { close(job); tell(job, worked ? LINES.vibeLive : LINES.updateFailed(title)) }
      return waited.map(({ chat }) => chat)
    }
  }
}
