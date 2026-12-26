import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { DATA_DIR } from './config.js'

/**
 * The owner's own stickers, in data/weeb. stickers.json maps each name to what it shows and when it fits,
 * and the picture is <name>.webp. Gemini reads those descriptions to choose one.
 * An entry like { "topic": "food", "when": "..." } is only used when that topic really comes up.
 */
export function createWeebStickers(folder = path.join(DATA_DIR, 'weeb')) {
  const file = path.join(folder, 'stickers.json')
  const all = existsSync(file)
    ? Object.entries(JSON.parse(readFileSync(file, 'utf8')))
      .map(([name, entry]) => ({ name, ...(typeof entry === 'string' ? { when: entry } : entry), path: path.join(folder, `${name}.webp`) }))
      .filter(sticker => existsSync(sticker.path))
    : []
  const last = new Map()
  /** How many plain text replies each chat got since the last sticker. */
  const textsSince = new Map()
  return {
    /** Stickers stay special: at least three plain replies in between, and then only about half the time. */
    isDue: chatId => (textsSince.get(chatId) ?? 3) >= 3 && Math.random() < 0.5,
    answeredInText: chatId => { textsSince.set(chatId, (textsSince.get(chatId) ?? 3) + 1) },
    /** What can be sent here now. The one just used is left out, so it never repeats itself. */
    choices: chatId => all.filter(({ name }) => name !== last.get(chatId)).map(({ name, when, topic }) => ({ name, when, topic })),
    read(chatId, name) {
      const sticker = all.find(candidate => candidate.name === name)
      if (!sticker) throw new Error('There is no sticker with that name. Pick one from the list, or answer in text.')
      last.set(chatId, name)
      textsSince.set(chatId, 0)
      return readFileSync(sticker.path)
    }
  }
}
