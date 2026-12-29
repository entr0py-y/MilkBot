import path from 'node:path'
import { dayOf } from './activity.js'
import { DATA_DIR } from './config.js'
import { findPerson, openStore } from './store.js'

/** How many people are in several lists of ids together. Someone who shows up under different ids is still one person. */
export function countPeople(lists) {
  const parent = new Map()
  const root = id => {
    while (parent.get(id) !== id) id = parent.get(id)
    return id
  }
  for (const ids of lists) {
    for (const id of ids) if (!parent.has(id)) parent.set(id, id)
    for (const id of ids.slice(1)) parent.set(root(id), root(ids[0]))
  }
  return [...parent].filter(([id, up]) => id === up).length
}

/**
 * How much the whole bot is used, for /globalstat: who used it, how often each command ran and what it sent.
 * Only ids and numbers, never what anyone said.
 */
export function createUsage({ store = openStore(path.join(DATA_DIR, 'usage.json')), now = Date.now } = {}) {
  const { data } = store
  data.since ??= dayOf(now())
  data.users ??= []
  data.commands ??= {}
  for (const name of ['chats', 'sent', 'stickers']) data[name] ??= 0
  let changed = false

  function met(ids) {
    if (!ids?.length) return
    const person = findPerson(data.users, ids, () => {})
    if (person) person.ids = [...new Set([...person.ids, ...ids])]
    else data.users.push({ ids: [...ids] })
  }

  return {
    /** A command someone may use. */
    ran(name, ids) {
      met(ids)
      data.commands[name] = (data.commands[name] ?? 0) + 1
      const day = dayOf(now())
      if (data.today?.day !== day) data.today = { day, count: 0 }
      data.today.count += 1
      if (data.today.count >= (data.best?.count ?? 0)) data.best = { ...data.today }
      changed = true
    },
    /** Commands from before they were counted, as far as other records still show them. Only added once. */
    remember(past) {
      if (data.before !== undefined) return
      data.before = 0
      for (const [name, count] of Object.entries(past)) {
        const missing = Math.max(0, count - (data.commands[name] ?? 0))
        if (missing) data.commands[name] = (data.commands[name] ?? 0) + missing
        data.before += missing
      }
      changed = true
    },
    /** Someone talking to the AI. */
    talked(ids) {
      met(ids)
      data.chats += 1
      changed = true
    },
    /** A message the bot sent. */
    sent(content) {
      data.sent += 1
      if (content.sticker) data.stickers += 1
      changed = true
    },
    /** How often each command ran. */
    counts: () => ({ ...data.commands }),
    /** Everything together. `others` are the ids of people known to have used the bot before this was counted. */
    totals(others = []) {
      const commands = Object.entries(data.commands).sort(([, a], [, b]) => b - a)
      return {
        since: data.since, before: data.before ?? 0, users: countPeople([...data.users.map(({ ids }) => ids), ...others]),
        commands: commands.reduce((sum, [, count]) => sum + count, 0), top: commands.slice(0, 3).map(([name, count]) => ({ name, count })),
        today: data.today?.day === dayOf(now()) ? data.today.count : 0, best: data.best ?? null,
        chats: data.chats, sent: data.sent, stickers: data.stickers, songs: (data.commands.song ?? 0) + (data.commands.flac ?? 0)
      }
    },
    /** Written now and then instead of on every message. */
    save() {
      if (!changed) return
      store.save()
      changed = false
    }
  }
}
