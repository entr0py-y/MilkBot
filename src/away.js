import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { DATA_DIR } from './config.js'

const CATCH_UP = 90_000
const EDITABLE = 14 * 60_000

/**
 * Keeps track of when the bot was away, so people who wrote to it meanwhile hear back.
 * A bot that is off can't say so. It can only announce it before, and apologise after.
 */
export function createAway({ file = path.join(DATA_DIR, 'away.json'), now = Date.now } = {}) {
  let data = { lastOnline: 0, notices: [] }
  try {
    data = { ...data, ...JSON.parse(readFileSync(file, 'utf8')) }
  } catch { /* A missing or damaged file only means nobody hears about the last break. */ }
  const save = () => {
    try {
      writeFileSync(`${file}.tmp`, JSON.stringify(data), { mode: 0o600 })
      renameSync(`${file}.tmp`, file)
    } catch (error) { console.error('Could not save when the bot was online:', error.message) }
  }
  let since = data.lastOnline || null
  let until = Infinity

  return {
    /** When it was last seen connected before this start, or 0. */
    lastOnline: data.lastOnline,
    /** Called regularly while connected. After a crash or a dead battery, this is how it knows when it went away. */
    beat() { data.lastOnline = now(); save() },
    wentOffline() { if (since === null || now() > until) since = now(); until = Infinity },
    cameBack() { until = now() + CATCH_UP },
    /** Whether a message arrived while the bot was away. Only true for a moment after it returns. */
    missed: sentAt => since !== null && now() < until && sentAt >= since - 5000,
    /** Remembers an "updating" message, to turn it into "back" later. */
    announced(key) { data.notices.push({ key, at: now() }); save() },
    takeNotices() {
      const fresh = data.notices.filter(({ at }) => now() - at < EDITABLE).map(({ key }) => key)
      data.notices = []
      save()
      return fresh
    }
  }
}
