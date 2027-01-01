import { randomInt } from 'node:crypto'
import { dayOf } from './activity.js'
import { LINES } from './voice.js'

/** Every game starts with this much in it, and a wrong guess leaves only this. */
export const DICE_BASE = 300
/** What the pot is multiplied by after each right guess. The last step ends the game by itself. */
export const LADDER = [1.5, 2, 3, 5, 8, 12, 20, 30, 50, 100]
/** Someone who stops answering gets what they had, after this long. */
const IDLE_MS = 3 * 60_000
const HIGHER = /^(?:h|hi|high|higher|up|\+|⬆️)$/i, LOWER = /^(?:l|lo|low|lower|down|-|⬇️)$/i, BANK = /^(?:b|bank|cash|cashout|cash out|stop|take)$/i

export const potAt = round => round ? Math.round(DICE_BASE * LADDER[round - 1]) : DICE_BASE

/**
 * Higher or lower, once a day per person. A die is rolled, the player says whether the next roll is higher or lower,
 * and every right guess climbs the ladder. They can bank whenever they like. A wrong guess leaves them with only the base.
 */
export function createDice({ coins, mark = () => {}, announce = () => {}, random = randomInt, now = Date.now, later = setTimeout }) {
  const games = new Map()
  const roll = () => random(6) + 1
  const keyOf = (chat, ids) => [...games.keys()].find(key => key.startsWith(`${chat} `) && games.get(key).ids.some(id => ids.includes(id)))
  const next = round => ({ mult: LADDER[round], pot: potAt(round + 1) })

  function finish(key, pot) {
    const game = games.get(key)
    clearTimeout(game.timer)
    games.delete(key)
    return coins.add(game.chat, game.ids, game.pays ? pot : 0, 'dice')
  }
  /** A game for fun says so under its last words, which talk about coins that don't move. */
  const told = (game, line) => game.pays ? line : `${line}\n${LINES.diceNoCoins}`
  /** Whoever walks away keeps what they had. */
  function wait(key) {
    const game = games.get(key)
    clearTimeout(game.timer)
    game.timer = later(() => {
      if (games.get(key) !== game) return
      const pot = potAt(game.round)
      finish(key, pot)
      announce(game.chat, told(game, LINES.diceLeft(game.name, pot)))
    }, IDLE_MS)
    game.timer?.unref?.()
  }

  return {
    isOn: (chat, ids) => Boolean(keyOf(chat, ids)),
    /** Whether a message is a move in someone's own game. */
    isMove: (chat, ids, text) => Boolean(keyOf(chat, ids)) && [HIGHER, LOWER, BANK].some(move => move.test(text.trim())),
    start(chat, ids, name) {
      if (keyOf(chat, ids)) return LINES.diceOn
      const today = dayOf(now())
      if (coins.get(chat, ids, 'diceDay') === today) return LINES.diceDone
      coins.set(chat, ids, { diceDay: today })
      const key = `${chat} ${ids[0]}`, first = roll()
      const pays = coins.claim(chat, ids, today).ok
      games.set(key, { chat, ids, name, die: first, round: 0, pays })
      wait(key)
      mark(chat, ids, name, 'played:dice')
      return told(games.get(key), LINES.diceStart(first, next(0), DICE_BASE))
    },
    move(chat, ids, text) {
      const key = keyOf(chat, ids)
      if (!key) return null
      const game = games.get(key), said = text.trim()
      if (BANK.test(said)) {
        const pot = potAt(game.round)
        return told(game, LINES.diceBanked(pot, finish(key, pot)))
      }
      const up = HIGHER.test(said)
      if (!up && !LOWER.test(said)) return null
      const rolled = roll()
      // The same number doesn't count: nothing is lost and the game stays on the same step, so the next roll is a fresh chance.
      if (rolled === game.die) {
        wait(key)
        return LINES.diceTie(rolled, potAt(game.round))
      }
      if (up !== rolled > game.die) {
        const lost = potAt(game.round), total = finish(key, DICE_BASE)
        return told(game, LINES.diceBust(rolled, lost, total, DICE_BASE))
      }
      game.round++, game.die = rolled
      const pot = potAt(game.round)
      if (game.round === LADDER.length) {
        mark(chat, ids, game.name, 'diceTop')
        return told(game, LINES.diceTop(rolled, LADDER.at(-1), pot, finish(key, pot)))
      }
      wait(key)
      return LINES.diceRight(rolled, LADDER[game.round - 1], pot, next(game.round))
    }
  }
}
