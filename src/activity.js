import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { DATA_DIR } from './config.js'

const DAYS = 7
const DAY_MS = 24 * 60 * 60_000

/** The date on this device's clock, like 2026-12-26. */
export const dayOf = time => new Date(time).toLocaleDateString('en-CA')

/** How many messages each person sent per day in each group, for a week, and what they call themselves. Never what they said. */
export function createActivity({ file = path.join(DATA_DIR, 'activity.json'), now = Date.now } = {}) {
  let chats = {}
  let changed = false
  try {
    chats = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    // Losing the counts is no reason to stay off.
    if (error.code !== 'ENOENT') console.error('Could not read the message counts, starting fresh.')
  }
  // Counted from the end of today, so "a week" is always the last 7 dates.
  const recentDays = () => Array.from({ length: DAYS }, (_, ago) => dayOf(now() - ago * DAY_MS))

  return {
    count(chat, ids, name, sentAt = now()) {
      const day = dayOf(sentAt)
      const keep = recentDays()
      if (!ids.length || !keep.includes(day)) return
      const data = chats[chat] ??= { since: day, days: {}, names: {} }
      // The hidden id comes first, because it's the one that never changes.
      const id = ids.find(id => id.endsWith('@lid')) ?? ids[0]
      const counts = data.days[day] ??= {}
      counts[id] = (counts[id] ?? 0) + 1
      if (name) for (const each of ids) data.names[each] = name
      for (const old of Object.keys(data.days)) if (!keep.includes(old)) delete data.days[old]
      changed = true
    },
    /** A game someone won, kept for the day so /paper can report it. */
    won(chat, ids, name, game) {
      const data = chats[chat], day = dayOf(now())
      if (!data || !ids?.length) return
      const id = ids.find(id => id.endsWith('@lid')) ?? ids[0]
      // Only today's are ever read, so yesterday's go.
      const wins = data.wins?.[day] ?? {}
      const entry = wins[`${id} ${game}`] ??= { id, game, times: 0 }
      entry.times += 1
      if (name) for (const each of ids) data.names[each] = name
      data.wins = { [day]: wins }
      changed = true
    },
    /** Today in one group: how much each of `people` wrote, most first, and the games won. */
    today(chat, people) {
      const day = dayOf(now()), counts = chats[chat]?.days[day] ?? {}
      return {
        talkers: people.map(ids => ({ ids, count: ids.reduce((sum, id) => sum + (counts[id] ?? 0), 0) })).filter(({ count }) => count).sort((a, b) => b.count - a.count),
        wins: Object.values(chats[chat]?.wins?.[day] ?? {}).filter(({ id }) => people.some(ids => ids.includes(id))).sort((a, b) => b.times - a.times)
      }
    },
    /** People with their counts, most active first. `people` are lists of ids. */
    ranking(chat, people) {
      const keep = recentDays()
      const days = Object.entries(chats[chat]?.days ?? {}).filter(([day]) => keep.includes(day)).map(([, counts]) => counts)
      return people.map(ids => ({ ids, count: days.reduce((sum, counts) => sum + ids.reduce((all, id) => all + (counts[id] ?? 0), 0), 0) }))
        .sort((a, b) => b.count - a.count)
    },
    /** The day counting began, or null when that was more than a week ago. */
    since(chat) {
      const since = chats[chat]?.since
      return since && since > recentDays().at(-1) ? since : null
    },
    /** How much someone wrote this week in all groups together. */
    everywhere(ids) { return Object.keys(chats).reduce((sum, chat) => sum + this.ranking(chat, [ids])[0].count, 0) },
    nameOf: (chat, ids) => ids.map(id => chats[chat]?.names[id]).find(Boolean)?.replace(/[*_~]/g, '').trim() ?? '',
    drop(chat) {
      if (chats[chat]) { delete chats[chat]; changed = true }
    },
    /** Written now and then instead of on every message. */
    save() {
      if (!changed) return
      writeFileSync(`${file}.tmp`, JSON.stringify(chats), { mode: 0o600 })
      renameSync(`${file}.tmp`, file)
      changed = false
    }
  }
}
