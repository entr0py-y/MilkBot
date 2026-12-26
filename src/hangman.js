import { randomInt } from 'node:crypto'
import { WORDS } from './content.js'

const LIVES = 6
const IDLE_MS = 15 * 60_000
const REMEMBER = 60

const DRAWING = [
  [' ', '   ', '   '], ['O', '   ', '   '], ['O', ' | ', '   '], ['O', '/| ', '   '], ['O', '/|\\', '   '], ['O', '/|\\', '/  '], ['O', '/|\\', '/ \\']
]
const draw = misses => {
  const [head, body, legs] = DRAWING[misses]
  return ['+---+', `|   ${head}`, `|  ${body}`, `|  ${legs}`, '=====', ''].map(line => line.trimEnd()).join('\n')
}
const letters = text => text.toLowerCase().replace(/[^a-z]/g, '')

/** One game per chat. Games live in memory, so a restart ends them. */
export function createHangman({ now = Date.now, pick = list => list[randomInt(list.length)] } = {}) {
  const games = new Map()
  const used = new Map()
  const all = Object.entries(WORDS).flatMap(([hint, words]) => words.split(' ').map(word => ({ hint, word })))

  const current = chat => {
    const game = games.get(chat)
    if (game && now() - game.at > IDLE_MS) games.delete(chat)
    return games.get(chat)
  }
  const show = ({ word, hint, right, wrong }) => {
    const shown = [...word].map(letter => right.has(letter) ? letter.toUpperCase() : '_').join(' ')
    return `\`\`\`${draw(wrong.size)}${shown}\`\`\`\nhint: *${hint}*${wrong.size ? `\nwrong: ${[...wrong].join(' ')}` : ''}\n${LIVES - wrong.size} ${LIVES - wrong.size === 1 ? 'life' : 'lives'} left`
  }

  return {
    board: chat => { const game = current(chat); return game && show(game) },
    isStarter: (chat, ids) => Boolean(current(chat)?.starter.some(id => ids.includes(id))),
    start(chat, starter) {
      const recent = used.get(chat) ?? []
      const { word, hint } = pick(all.filter(({ word }) => !recent.includes(word)))
      used.set(chat, [...recent, word].slice(-REMEMBER))
      games.set(chat, { word, hint, starter, right: new Set(), wrong: new Set(), at: now() })
      return show(games.get(chat))
    },
    /** Ends the game and returns the word. */
    stop(chat) {
      const word = current(chat)?.word
      games.delete(chat)
      return word
    },
    /** Whether a plain message is a guess: a single letter, or the whole word. Wrong words are just people talking. */
    isGuess(chat, text) {
      const game = current(chat)
      return Boolean(game) && (/^[a-z]$/i.test(text.trim()) || letters(text) === game.word)
    },
    /** Plays a guess. Returns what happened, or null when the game just ended. */
    guess(chat, text) {
      const game = current(chat)
      if (!game) return null
      const { word, right, wrong } = game
      const guessed = letters(text)
      game.at = now()
      const hidden = [...word].filter(letter => !right.has(letter)).length
      if (guessed === word) {
        games.delete(chat)
        return { result: 'won', word, found: hidden }
      }
      if (right.has(guessed) || wrong.has(guessed)) return { result: 'repeat', letter: guessed }
      if (!word.includes(guessed)) {
        wrong.add(guessed)
        if (wrong.size < LIVES) return { result: 'wrong', letter: guessed, board: show(game) }
        games.delete(chat)
        return { result: 'lost', word, drawing: `\`\`\`${draw(LIVES)}\`\`\`` }
      }
      right.add(guessed)
      const found = [...word].filter(letter => letter === guessed).length
      if (found < hidden) return { result: 'right', letter: guessed, found, board: show(game) }
      games.delete(chat)
      return { result: 'won', word, found }
    }
  }
}
