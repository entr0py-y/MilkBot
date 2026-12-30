import { randomInt } from 'node:crypto'
import { WORDS } from './content.js'

const LIVES = 6
const IDLE_MS = 15 * 60_000
/** How many of the words have to come up in a group before one may come again. */
const REST = 0.7
const WAIT_MS = 10_000

const DRAWING = [
  [' ', '   ', '   '], ['O', '   ', '   '], ['O', ' | ', '   '], ['O', '/| ', '   '], ['O', '/|\\', '   '], ['O', '/|\\', '/  '], ['O', '/|\\', '/ \\']
]
const draw = misses => {
  const [head, body, legs] = DRAWING[misses]
  return ['+---+', `|   ${head}`, `|  ${body}`, `|  ${legs}`, '=====', ''].map(line => line.trimEnd()).join('\n')
}
const letters = text => text.toLowerCase().replace(/[^a-z]/g, '')

/** One game per chat. With a `store`, games survive a restart. */
export function createHangman({ store = { data: {}, save() {} }, now = Date.now, pick = list => list[randomInt(list.length)] } = {}) {
  const games = new Map(Object.entries(store.data.games ?? {}).map(([chat, game]) => [chat, { ...game, right: new Set(game.right), wrong: new Set(game.wrong), waiting: new Map() }]))
  const used = new Map(Object.entries(store.data.used ?? {}))
  const save = () => {
    store.data.games = Object.fromEntries([...games].map(([chat, { waiting, ...game }]) => [chat, { ...game, right: [...game.right], wrong: [...game.wrong] }]))
    store.data.used = Object.fromEntries(used)
    store.save()
  }
  const all = Object.entries(WORDS).flatMap(([hint, words]) => words.split(' ').map(word => ({ hint, word })))
  const remember = Math.floor(all.length * REST)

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
      used.set(chat, [...recent, word].slice(-remember))
      games.set(chat, { word, hint, starter, right: new Set(), wrong: new Set(), waiting: new Map(), at: now(), started: now() })
      save()
      return show(games.get(chat))
    },
    /** What tells this chat's game apart from the ones before, or null without one. */
    id: chat => { const game = current(chat); return game ? `hangman:${chat}:${game.started ?? game.word}` : null },
    /** Ends the game and returns the word. */
    stop(chat) {
      const word = current(chat)?.word
      games.delete(chat)
      save()
      return word
    },
    /** Whether a plain message is a guess: a single letter, or the whole word. Wrong words are just people talking. */
    isGuess(chat, text) {
      const game = current(chat)
      return Boolean(game) && (/^[a-z]$/i.test(text.trim()) || letters(text) === game.word)
    },
    /** Whether a text gives the word away. */
    isSpoiled(chat, text) {
      const game = current(chat), words = text.toLowerCase().split(/[^a-z]+/).filter(Boolean)
      return Boolean(game) && words.some((word, at) => word === game.word || word + words[at + 1] === game.word)
    },
    /** Plays a guess. Returns what happened, or null when the game just ended or there is nothing to say. */
    guess(chat, person, text) {
      const result = play(chat, person, text)
      if (result) save()
      return result
    }
  }

  function play(chat, person, text) {
    const game = current(chat)
    if (!game) return null
    // After a wrong letter there's a short wait, so nobody burns all the lives alone in five seconds.
    const wait = game.waiting.get(person)
    if (wait && wait.until > now()) {
      if (wait.told) return null
      wait.told = true
      return { result: 'wait', seconds: Math.ceil((wait.until - now()) / 1000) }
    }
    const { word, right, wrong } = game
    const guessed = letters(text)
    game.at = now()
    const hidden = [...word].filter(letter => !right.has(letter)).length
    if (guessed === word) {
      games.delete(chat)
      return { result: 'won', word, found: hidden }
    }
    // A whole word that isn't the one was meant for the game before.
    if (guessed.length > 1) return null
    if (right.has(guessed) || wrong.has(guessed)) return { result: 'repeat', letter: guessed }
    if (!word.includes(guessed)) {
      wrong.add(guessed)
      game.waiting.set(person, { until: now() + WAIT_MS })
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
