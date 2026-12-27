import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { DATA_DIR } from './config.js'

const MAX_CHATS = 200
const DAY = 24 * 60 * 60_000
const MAX_AGE = 7 * DAY
/** Notes are only a few short facts, and get better with time. */
const NOTES_AGE = 60 * DAY

/** The last exchanges of each chat, and a few notes about older ones, kept on this device so a restart doesn't wipe them. Works like a Map. */
export function createMemory(file = path.join(DATA_DIR, 'memory.json'), now = Date.now) {
  let chats = {}
  try {
    chats = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    // A damaged file only costs the bot its memory, so it starts fresh.
    if (error.code !== 'ENOENT') console.error('Could not read the saved chats, starting fresh.')
  }
  const isFresh = ({ at }, age = MAX_AGE) => now() - at < age
  const find = id => Object.hasOwn(chats, id) ? chats[id] : null
  const save = () => {
    const recent = Object.entries(chats).filter(([, chat]) => isFresh(chat) || (chat.notes && isFresh(chat, NOTES_AGE))).sort(([, a], [, b]) => b.at - a.at)
    chats = Object.fromEntries(recent.slice(0, MAX_CHATS).map(([id, chat]) => [id, isFresh(chat) ? chat : { ...chat, turns: [] }]))
    writeFileSync(`${file}.tmp`, JSON.stringify(chats), { mode: 0o600 })
    renameSync(`${file}.tmp`, file)
  }
  return {
    get: id => find(id) && isFresh(find(id)) ? find(id).turns : undefined,
    set(id, turns) { const notes = this.notes.get(id); chats[id] = { at: now(), turns, ...(notes && { notes }) }; save() },
    /** Forgets what was said. The notes go separately. */
    delete(id) {
      if (find(id)?.notes) chats[id] = { ...find(id), turns: [] }
      else delete chats[id]
      save()
    },
    /** Works like a Map as well. */
    notes: {
      get: id => find(id) && isFresh(find(id), NOTES_AGE) ? find(id).notes : undefined,
      set(id, notes) { chats[id] = { turns: [], ...find(id), at: now(), notes }; save() },
      delete(id) {
        if (!find(id)?.notes) return
        delete chats[id].notes
        if (!chats[id].turns.length) delete chats[id]
        save()
      }
    }
  }
}
