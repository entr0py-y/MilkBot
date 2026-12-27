import { execFile } from 'node:child_process'
import { statfs } from 'node:fs/promises'
import { promisify } from 'node:util'
import { duration } from './afk.js'
import { dayOf } from './activity.js'
import { DATA_DIR } from './config.js'
import { reasonOf } from './trouble.js'
import { LINES } from './voice.js'

const run = promisify(execFile)
const DAY = 24 * 60 * 60_000
/** yt-dlp has to keep up with the sites it reads. */
const OLD_DOWNLOADER = 60 * DAY
export const LOW_SPACE = 500_000_000

const versionOf = async (name, flag) => (await run(name, [flag], { timeout: 15_000 })).stdout.trim()
export const freeSpace = async (dir = DATA_DIR) => { const { bavail, bsize } = await statfs(dir); return bavail * bsize }
export const inGigabytes = bytes => `${(bytes / 1e9).toFixed(1)} gb`
export const inTime = (work, ms) => Promise.race([work, new Promise((resolve, reject) => { setTimeout(() => reject(new Error('took too long')), ms).unref() })])

/**
 * Looks at everything the bot needs, for /health. `account()` returns { since, limitedUntil, isWarned, isKnown } about WhatsApp.
 * Every check is on its own, so one that fails or hangs doesn't hide the others.
 */
export function createHealth({ gemini, pace, trouble, update, backup, account, version = versionOf, space = freeSpace, now = Date.now, patience = 20_000 }) {
  const ago = at => { const seconds = Math.max(0, Math.round((now() - at) / 1000)); return seconds < 60 ? 'just now' : `${duration(seconds)} ago` }

  const checks = {
    async whatsapp() {
      const { since, limitedUntil, isWarned, isKnown } = await account()
      if (limitedUntil > now()) return { isBad: true, line: LINES.healthLimited(duration(Math.ceil((limitedUntil - now()) / 60_000) * 60)) }
      if (pace.isPaused()) return { isBad: true, line: LINES.healthPaused }
      return { isBad: !since || isWarned, line: LINES.healthWhatsapp(since && duration(Math.round((now() - since) / 1000)), isWarned, isKnown) }
    },
    async ai({ main }) { return { isBad: !main.ok, line: LINES.healthAi(main) } },
    async spare({ spare }) { return spare && { isBad: !spare.ok, line: LINES.healthSpare(spare) } },
    async downloads() {
      const found = await version('yt-dlp', '--version').catch(() => ''), [, year, month, day] = /^(\d{4})\.(\d\d)\.(\d\d)/.exec(found) ?? []
      const made = year && new Date(Number(year), month - 1, Number(day)).getTime(), isOld = made && now() - made > OLD_DOWNLOADER
      return { isBad: !found || Boolean(isOld), line: LINES.healthDownloads(found && (made ? new Date(made).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : found.slice(0, 20)), isOld) }
    },
    async sound() {
      const found = await version('ffmpeg', '-version').catch(() => '')
      return { isBad: !found, line: LINES.healthSound(Boolean(found)) }
    },
    async space() {
      const free = await space()
      return { isBad: free < LOW_SPACE, line: LINES.healthSpace(inGigabytes(free)) }
    },
    async backup() {
      const last = backup.list().at(-1)?.slice(7, 17)
      return { isBad: !last, line: LINES.healthBackup(last && (last === dayOf(now()) ? 'today' : last === dayOf(now() - DAY) ? 'yesterday' : last)) }
    },
    async update() {
      const found = await update.check()
      return { isNews: Boolean(found), line: LINES.healthUpdate(found?.title) }
    }
  }

  return async function check() {
    const ai = gemini.test()
    const results = await Promise.all(Object.entries(checks).map(async ([name, look]) => {
      try { return await inTime(look(name === 'ai' || name === 'spare' ? await ai : null), patience) } catch (error) { return { isBad: true, line: LINES.healthUnknown(name, reasonOf(error)) } }
    }))
    const lines = results.filter(Boolean).map(({ isBad, isNews, line }) => `${isBad ? '⚠️' : isNews ? '⬆️' : '✅'} ${line}`)
    const problems = trouble.list().map(problem => ({ ...problem, ago: ago(problem.at) }))
    return LINES.health({ lines, sent: [pace.sentIn(1), pace.sentIn(60), pace.sentIn(24 * 60)], problems, bad: results.filter(result => result?.isBad).length })
  }
}
