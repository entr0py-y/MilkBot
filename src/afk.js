import { LINES } from './voice.js'

const REPEAT_MS = 2 * 60_000

export const duration = seconds => {
  const minutes = Math.floor(seconds / 60), hours = Math.floor(minutes / 60), days = Math.floor(hours / 24)
  if (days) return `${days}d ${hours % 24}h`
  return hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`
}

/** Looks at every message in a group for people who are away: them coming back, or someone calling them. */
export function createAfk({ state, now = Date.now }) {
  const told = new Map()

  /**
   * `about` are the people a message tags or replies to. `quiet` is for old messages, which change things but get no answer.
   * Returns what to say, or nothing.
   */
  return function check({ chat, sender, about, command, quiet = false }) {
    const gone = state.afkIn(chat)
    if (!gone.length) return ''
    const lines = []
    const self = gone.find(({ ids }) => ids.some(id => sender.includes(id)))
    // Whatever comes next is news again.
    if (self) told.delete(`${chat} ${self.ids[0]}`)
    // Changing the reason isn't coming back.
    if (self && command !== 'afk') {
      state.clearAfk(chat, sender)
      lines.push(LINES.afkBack(self.name, duration((now() - self.since) / 1000)))
    }
    // A command about someone, like /ship, isn't calling them.
    for (const { ids, name, reason, since } of command ? [] : gone) {
      const key = `${chat} ${ids[0]}`
      if (ids.some(id => sender.includes(id)) || !ids.some(id => about.includes(id)) || now() - (told.get(key) ?? -Infinity) < REPEAT_MS) continue
      if (!quiet) told.set(key, now())
      lines.push(LINES.afkAway(name, reason, duration((now() - since) / 1000)))
    }
    return quiet ? '' : lines.join('\n')
  }
}
