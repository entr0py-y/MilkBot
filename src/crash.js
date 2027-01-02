import { randomInt } from 'node:crypto'
import { tag } from './fun.js'
import { potShare } from './lottery.js'
import { LOST } from './money.js'
import { BOOST_MOST, leftOf, spend } from './powers.js'
import { createStakes } from './stakes.js'
import { LINES } from './voice.js'

export const CRASH_MIN = 100, CRASH_MAX = 5000
/** What a bet is worth after each step. The last one lands by itself. */
export const STEPS = [1.2, 1.5, 2, 3, 6, 12, 24]
/** How much of what's bet comes back in the long run, wherever people get out. Like /bet, a little less than all of it. */
export const RETURNS = 0.96
const MOST = 10
export const CRASH_LOBBY_MS = 30_000
/** From one step to the next, counted from when everyone can see it. */
export const STEP_MS = 4000
const OUT = /^\s*(?:out|cash ?out|cash|bank|jump|nikal|nikalo|bahar)\s*[.!]*\s*$/i

const same = (ids, others) => ids.some(id => others.includes(id))
const clean = name => (name ?? '').replace(/[*_~`]/g, '').trim() || 'someone'
/** How likely it is to make it to this step from the one before. Getting to 6x happens 0.96 / 6 of the time, so no way of playing is better than another. */
export const chanceOf = step => step ? STEPS[step - 1] / STEPS[step] : RETURNS / STEPS[0]

/**
 * A multiplier climbs, and everyone who bet has to get out before it crashes. All on the same flight, each with their own bet.
 * The flight is one message that changes, so a round is only a few messages long.
 * `say(chat, { text, mentions })` sends something and returns the sent message, or changes an earlier one with `edit: key`.
 */
export function createCrash({ store, say, coins, lottery = null, mark = () => {}, beat = () => {}, random = randomInt, later = setTimeout, most = () => Infinity }) {
  const games = new Map(), stakes = createStakes({ store, coins, what: 'crash' })
  const after = (chat, game, ms, act) => {
    const step = ++game.step
    later(() => { if (games.get(chat) === game && game.step === step) act() }, ms)?.unref?.()
  }
  const tell = (chat, text, about = []) => Promise.resolve(say(chat, { text, mentions: about.map(({ ids }) => ids[0]) }))
  const goesOn = at => random(1_000_000) < Math.round(chanceOf(at) * 1_000_000)
  const listed = game => game.players.map(({ name, stake }) => `${name} ${stake}`)
  const poster = game => LINES.crashLobby({ bets: listed(game), stake: game.stake, seconds: CRASH_LOBBY_MS / 1000, most: MOST, open: game.stage === 'lobby' })
  const change = (chat, sending, text) => Promise.resolve(sending).then(sent => sent?.key && say(chat, { text, edit: sent.key })).catch(error => console.error('Could not change a message:', error.message))

  function enter(chat, game, ids, name, stake) {
    stakes.put(chat, ids, stake)
    game.players.push({ ids, name: clean(name), stake, out: null })
    if (game.players.length === MOST) begin(chat, game)
  }

  const board = game => LINES.crashFlight(game.at < 0 ? 1 : STEPS[game.at], game.at + 1, game.players.map(({ name, stake, out }) => ({ name, stake, out })), game.at >= 0)
  function begin(chat, game) {
    game.stage = 'fly'
    game.step++
    change(chat, game.post, poster(game))
    game.flight = tell(chat, board(game)).catch(() => null)
    game.flight.then(() => { if (games.get(chat) === game) after(chat, game, STEP_MS, () => climb(chat, game)) })
  }

  function climb(chat, game) {
    if (!goesOn(game.at + 1)) return finish(chat, game, LINES.crashBoom(game.at < 0 ? null : STEPS[game.at]))
    game.at++
    if (game.at === STEPS.length - 1) {
      for (const player of game.players) if (!player.out) leave(chat, game, player)
      return finish(chat, game, LINES.crashTop(STEPS.at(-1)))
    }
    change(chat, game.flight, board(game)).then(() => { if (games.get(chat) === game) after(chat, game, STEP_MS, () => climb(chat, game)) })
  }

  function leave(chat, game, player) {
    player.out = STEPS[game.at]
    player.pays = Math.floor(player.stake * player.out)
    stakes.settle(chat, player.ids)
    coins.add(chat, player.ids, player.pays, 'crash cash-out')
  }

  function finish(chat, game, news) {
    games.delete(chat)
    stakes.settle(chat)
    const { players } = game, lost = players.filter(({ out }) => !out), best = Math.max(0, ...players.map(({ out }) => out ?? 0))
    // A parachute from the shop gives some of it back.
    for (const player of lost) {
      if (!leftOf(coins, chat, player.ids, 'parachute')) continue
      player.back = Math.min(Math.floor(player.stake / 2), BOOST_MOST)
      spend(coins, chat, player.ids, 'parachute')
      coins.add(chat, player.ids, player.back, 'parachute')
    }
    // Like a lost /bet: some of it comes back to someone.
    const toPot = lottery ? potShare(lost.reduce((sum, { stake, back = 0 }) => sum + stake - back, 0)) : 0
    lottery?.feed(chat, toPot)
    for (const { ids, name, stake, back = 0 } of lost) mark(chat, ids, name, LOST, stake - back)
    // Alone anyone could do this all day, so only flights with other people count for the boards.
    if (players.length > 1) for (const { ids, name, out } of players) {
      mark(chat, ids, name, 'played:crash')
      if (out && out === best) for (const what of ['crashWins', 'won:crash']) mark(chat, ids, name, what)
    }
    // Whoever was out last beat all the others.
    beat(chat, 'crash', players.filter(({ out }) => out && out === best), players.filter(({ out }) => out !== best))
    for (const { ids, name } of lost) if (!coins.balance(chat, ids)) mark(chat, ids, name, 'broke')
    const ranked = [...players].sort((a, b) => (b.out ?? 0) - (a.out ?? 0) || b.stake - a.stake)
    tell(chat, LINES.crashOver(news, ranked.map(({ ids, stake, out, pays, back }) => ({ who: tag(ids[0]), stake, back, out, gain: out ? pays - stake : 0 })), toPot), ranked).catch(() => null)
  }

  return {
    isOn: chat => games.has(chat),
    isLobby: chat => games.get(chat)?.stage === 'lobby',
    isStarter: (chat, ids) => Boolean(games.get(chat)) && same(games.get(chat).starter, ids),
    isIn: (chat, ids) => Boolean(games.get(chat)?.players.some(player => same(player.ids, ids))),
    /** Opens a flight others can bet on. Whoever calls this knows that the coins are there. */
    open(chat, ids, name, stake) {
      const game = { stage: 'lobby', stake, starter: ids, players: [], step: 0, at: -1, messageId: null, told: [] }
      games.set(chat, game)
      enter(chat, game, ids, name, stake)
      game.post = tell(chat, poster(game)).catch(() => null)
      game.post.then(sent => {
        game.messageId = sent?.key?.id ?? null
        // Nobody can react to a message that never arrived.
        if (!game.messageId && games.get(chat) === game && game.stage === 'lobby') this.stop(chat)
      })
      after(chat, game, CRASH_LOBBY_MS, () => begin(chat, game))
    },
    /** Someone's own bet on a flight that hasn't left yet. */
    join(chat, ids, name, stake) {
      const game = games.get(chat)
      if (game?.stage !== 'lobby' || this.isIn(chat, ids)) return
      enter(chat, game, ids, name, stake)
      if (game.stage === 'lobby') change(chat, game.post, poster(game))
    },
    /** A reaction bets the same as whoever opened it, and taking it away gives the coins back. */
    reacted(chat, ids, name, messageId, emoji) {
      const game = games.get(chat)
      if (game?.stage !== 'lobby' || !game.messageId || messageId !== game.messageId) return false
      const mine = game.players.find(player => same(player.ids, ids))
      if (!emoji) {
        if (!mine || same(game.starter, ids)) return true
        game.players = game.players.filter(player => player !== mine)
        stakes.refund(chat, ids)
        change(chat, game.post, poster(game))
        return true
      }
      if (mine) return true
      if (game.stake > most(ids)) {
        if (!same(game.told, ids)) { game.told.push(...ids); tell(chat, LINES.stakeOverRank(tag(ids[0]), most(ids)), [{ ids }]).catch(() => null) }
        return true
      }
      const have = coins.balance(chat, ids)
      if (have < game.stake) {
        if (!same(game.told, ids)) { game.told.push(...ids); tell(chat, LINES.crashPoor(tag(ids[0]), have, CRASH_MIN), [{ ids }]).catch(() => null) }
        return true
      }
      this.join(chat, ids, name, game.stake)
      return true
    },
    /** Starts without waiting for the rest of the time. */
    go(chat) { if (this.isLobby(chat)) begin(chat, games.get(chat)) },
    /** Ends it, and everyone who's still in gets their bet back. */
    stop(chat) {
      games.delete(chat)
      stakes.refund(chat)
    },
    /** Whether a plain message is someone getting out who still can. */
    isMove(chat, ids, text) {
      const game = games.get(chat)
      return game?.stage === 'fly' && OUT.test(text) && game.players.some(player => !player.out && same(player.ids, ids))
    },
    /** Gets someone out. Returns the emoji to react with. The message with the flight says the rest. */
    move(chat, ids, text) {
      if (!this.isMove(chat, ids, text)) return null
      const game = games.get(chat)
      // It hasn't left the ground yet.
      if (game.at < 0) return '❌'
      leave(chat, game, game.players.find(player => same(player.ids, ids)))
      if (game.players.every(({ out }) => out)) {
        // How far it would have gone, so they can regret it.
        let far = game.at
        while (far < STEPS.length - 1 && goesOn(far + 1)) far++
        finish(chat, game, LINES.crashEmpty(STEPS[far], far === game.at))
      }
      return '✅'
    }
  }
}
