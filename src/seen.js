const KEEP_MS = 48 * 60 * 60_000
const MOST = 6000

/**
 * What was really written, for /quote and /lore. A reply carries its own copy of the message it answers, and a changed app can put anything in there.
 * Only in memory, for registered groups, and gone after two days, a restart, or when the group is unregistered.
 */
export function createSeen({ now = Date.now } = {}) {
  const messages = new Map()
  const fresh = key => { const found = messages.get(key); return found && now() - found.at < KEEP_MS ? found : null }
  return {
    add(chat, id, { ids, text, at, keepFor = Infinity }) {
      if (messages.size >= MOST) messages.delete(messages.keys().next().value)
      messages.set(`${chat} ${id}`, { chat, id, ids, text, at, until: at + keepFor, edited: false, deleted: false })
    },
    /** Only the one who wrote a message can change it. */
    edit(chat, id, ids, text) {
      const found = fresh(`${chat} ${id}`)
      if (found?.ids.some(each => ids.includes(each))) Object.assign(found, { text, edited: true })
    },
    /** Someone deleted it for everyone. `by` are their ids. */
    remove(chat, id, by = []) {
      const found = fresh(`${chat} ${id}`)
      if (found) Object.assign(found, { deleted: true, deletedAt: now(), byAuthor: found.ids.some(each => by.includes(each)) })
    },
    /** What someone last deleted of their own, for /snipe. What an admin took down stays down. */
    lastDeleted(chat) {
      const gone = [...messages.values()].filter(({ chat: where, at, until, byAuthor }) => where === chat && byAuthor && now() - at < KEEP_MS && now() < until)
      return gone.sort((a, b) => (b.deletedAt ?? b.at) - (a.deletedAt ?? a.at))[0] ?? null
    },
    /** Really lets go of what's too old or has disappeared, instead of only not showing it. */
    sweep() { for (const [key, { at, until }] of messages) if (now() - at >= KEEP_MS || now() >= until) messages.delete(key) },
    /** Forgets everything from one chat. */
    drop(chat) { for (const [key, { chat: where }] of messages) if (where === chat) messages.delete(key) },
    get size() { return messages.size },
    find: (chat, id) => fresh(`${chat} ${id}`),
    /** What can still be read in a chat, oldest first. Nothing that was deleted or has disappeared. */
    list: chat => [...messages.values()].filter(({ chat: where, at, until, deleted }) => where === chat && !deleted && now() - at < KEEP_MS && now() < until)
  }
}
