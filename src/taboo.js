import { randomInt } from 'node:crypto'
import { TABOOS } from './content.js'

export const TABOO_MS = 60 * 60_000
export const FINE = 250, FINE_MIN = 100, FINE_MAX = 1000
/** How many of the words have to come up in a group before one may come again. */
const REST = 0.7

/** Each word with the other ways people write it. */
const ALL = TABOOS.map(line => line.split(' '))
const once = text => text.replace(/(.)\1+/gu, '$1')
/** Whether someone wrote the word, on its own and not inside another one. "brooooo" counts, but "god" isn't "good". */
export function says(text, forms) {
  // What's in a link isn't something anyone said.
  const words = text.toLowerCase().replace(/https?:\/\/\S+/g, ' ').match(/\p{L}+/gu) ?? []
  return words.some(word => forms.includes(word) || (/(.)\1\1/u.test(word) && forms.some(form => once(form) === once(word))))
}

/**
 * A secret word nobody in a group may say for an hour. The first one who does pays a fine into the lottery, and that's the end of it.
 * It runs next to everything else, and over a restart.
 */
export function createTaboo({ store = { data: {}, save() {} }, coins, lottery = null, random = randomInt, now = Date.now }) {
  const games = store.data.games ??= {}, had = store.data.had ??= {}
  const end = chat => { const game = games[chat]; delete games[chat]; store.save(); return game }
  const current = chat => games[chat]?.until > now() ? games[chat] : null

  return {
    /** What's going on in a group, without the word: { letters, fine, minutes }, or null. */
    status(chat) {
      const game = current(chat)
      return game && { letters: game.word[0].length, fine: game.fine, minutes: Math.ceil((game.until - now()) / 60_000) }
    },
    isStarter: (chat, ids) => Boolean(games[chat]?.starter.some(id => ids.includes(id))),
    start(chat, starter, fine = FINE) {
      const recent = had[chat] ?? [], fresh = ALL.filter(([word]) => !recent.includes(word)), word = fresh[random(fresh.length)]
      had[chat] = [...recent, word[0]].slice(-Math.floor(ALL.length * REST))
      games[chat] = { word, fine, starter, until: now() + TABOO_MS }
      store.save()
      return this.status(chat)
    },
    /** Ends it early, and returns the word. */
    stop: chat => end(chat)?.word[0],
    drop(chat) { if (games[chat]) end(chat) },
    /** Listens to a message. When it has the word in it, whoever wrote it pays: { word, paid }. Nobody pays more than they have. */
    hear(chat, ids, text) {
      const game = current(chat)
      if (!game || !says(text, game.word)) return null
      end(chat)
      const paid = Math.min(game.fine, coins.balance(chat, ids))
      if (paid) { coins.add(chat, ids, -paid, 'taboo fine'); lottery?.feed(chat, paid) }
      return { word: game.word[0], paid }
    },
    /** The ones whose hour is over without anyone saying it, as [{ chat, word }]. Each only once. */
    over: () => Object.keys(games).filter(chat => games[chat].until <= now()).map(chat => ({ chat, word: end(chat).word[0] }))
  }
}
