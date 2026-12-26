import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { DATA_DIR } from './config.js'

const MAX_CHATS = 200
const MAX_AGE = 7 * 24 * 60 * 60_000

/** The last few exchanges of each chat, kept on this device so a restart doesn't wipe them. Works like a Map. */
export function createMemory(file = path.join(DATA_DIR, 'memory.json'), now = Date.now) {
  let chats = {}
  try {
    chats = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    // A damaged file only costs the bot its memory, so it starts fresh.
    if (error.code !== 'ENOENT') console.error('Could not read the saved chats, starting fresh.')
  }
  const save = () => {
    const recent = Object.entries(chats).filter(([, { at }]) => now() - at < MAX_AGE).sort(([, a], [, b]) => b.at - a.at)
    chats = Object.fromEntries(recent.slice(0, MAX_CHATS))
    writeFileSync(`${file}.tmp`, JSON.stringify(chats), { mode: 0o600 })
    renameSync(`${file}.tmp`, file)
  }
  return {
    get: id => Object.hasOwn(chats, id) && now() - chats[id].at < MAX_AGE ? chats[id].turns : undefined,
    set(id, turns) { chats[id] = { at: now(), turns }; save() },
    delete(id) { delete chats[id]; save() }
  }
}
