import { randomInt } from 'node:crypto'
import { tag } from './fun.js'
import { LOST } from './money.js'
import { createStakes } from './stakes.js'
import { LINES } from './voice.js'

export const HORSE_MIN = 100, HORSE_MAX = 5000
export const HORSES = 5
export const HORSE_LOBBY_MS = 30_000
/** From one stretch of the race to the next, counted from when everyone can see it. */
export const STRIDE_MS = 2500
export const TRACK = 12
const MOST = 10
const KEYCAP = /^([1-5])\uFE0F?\u20E3$/

const same = (ids, others) => ids.some(id => others.includes(id))
const clean = name => (name ?? '').replace(/[*_~`]/g, '').trim() || 'someone'

/**
 * Five horses, one message that changes while they run. Everyone puts in the same and backs a horse, and whoever backed the first one splits the pot.
 * When nobody backed the one that came first, the best placed one that someone did back counts, so there's always a winner and every backed horse has the same chance.
 * `say(chat, { text, mentions })` sends something and returns the sent message, or changes an earlier one with `edit: key`.
 */
export function createHorse({ store, say, coins, mark = () => {}, beat = () => {}, random = randomInt, later = setTimeout, most = () => Infinity }) {
  const games = new Map(), stakes = createStakes({ store, coins, what: 'horse race' })
  const after = (chat, game, ms, act) => {
    const step = ++game.step
    later(() => { if (games.get(chat) === game && game.step === step) act() }, ms)?.unref?.()
  }
  const tell = (chat, text, about = []) => Promise.resolve(say(chat, { text, mentions: about.map(({ ids }) => ids[0]) }))
  const change = (chat, sending, text) => Promise.resolve(sending).then(sent => sent?.key && say(chat, { text, edit: sent.key })).catch(error => console.error('Could not change a message:', error.message))

  /** The names on each horse, from the first to the fifth. */
  const stables = game => Array.from({ length: HORSES }, (_, at) => game.players.filter(({ horse }) => horse === at + 1).map(({ name }) => name))
  const poster = game => LINES.horseLobby({ stake: game.stake, stables: stables(game), seconds: HORSE_LOBBY_MS / 1000, most: MOST, players: game.players.length, open: game.stage === 'lobby' })
  const track = game => LINES.horseTrack(game.ran.map(far => TRACK - Math.min(far, TRACK)), stables(game), game.stake * game.players.length)

  /** The horse someone gets without naming one: any of the ones with the fewest on them. */
  function spare(game) {
    const counts = stables(game).map(names => names.length), least = Math.min(...counts)
    const free = counts.flatMap((count, at) => count === least ? [at + 1] : [])
    return free[random(free.length)]
  }

  function enter(chat, game, ids, name, horse) {
    stakes.put(chat, ids, game.stake)
    game.players.push({ ids, name: clean(name), horse: horse || spare(game) })
    if (game.players.length === MOST) begin(chat, game)
  }

  function begin(chat, game) {
    // A race against nobody is just watching horses.
    if (game.players.length < 2) {
      games.delete(chat)
      stakes.refund(chat)
      game.stage = 'run'
      change(chat, game.post, poster(game))
      tell(chat, LINES.horseAlone(game.players[0].name, game.stake)).catch(() => null)
      return
    }
    game.stage = 'run'
    game.step++
    change(chat, game.post, poster(game))
    game.message = tell(chat, track(game)).catch(() => null)
    game.message.then(() => { if (games.get(chat) === game) after(chat, game, STRIDE_MS, () => stride(chat, game)) })
  }

  function stride(chat, game) {
    game.ran = game.ran.map(far => far + 1 + random(3))
    if (game.ran.some(far => far >= TRACK)) return finish(chat, game)
    change(chat, game.message, track(game)).then(() => { if (games.get(chat) === game) after(chat, game, STRIDE_MS, () => stride(chat, game)) })
  }

  function finish(chat, game) {
    games.delete(chat)
    stakes.settle(chat)
    // Horses that are level are put in order by chance.
    const places = game.ran.map((far, at) => ({ horse: at + 1, far, toss: random(1_000_000) })).sort((a, b) => b.far - a.far || b.toss - a.toss).map(({ horse }) => horse)
    const { players, stake } = game, first = places[0], paid = places.find(horse => players.some(player => player.horse === horse))
    const winners = players.filter(player => player.horse === paid), losers = players.filter(player => player.horse !== paid)
    const pot = stake * players.length, share = Math.floor(pot / winners.length)
    for (const { ids } of winners) coins.add(chat, ids, share, 'horse race won')
    // With everyone on one horse nobody won anything.
    if (losers.length) {
      for (const { ids, name, horse } of players) {
        mark(chat, ids, name, 'played:horse')
        if (horse === paid) for (const what of ['horseWins', 'won:horse']) mark(chat, ids, name, what)
      }
      for (const { ids, name } of losers) mark(chat, ids, name, LOST, stake)
      beat(chat, 'horse race', winners, losers)
      for (const { ids, name } of losers) if (!coins.balance(chat, ids)) mark(chat, ids, name, 'broke')
    }
    // The result comes after the horses are seen to arrive.
    change(chat, game.message, track(game)).then(() => tell(chat, LINES.horseOver({ first, paid, winners: winners.map(({ ids }) => tag(ids[0])), gain: share - stake, stake }), winners)).catch(() => null)
  }

  return {
    isOn: chat => games.has(chat),
    isLobby: chat => games.get(chat)?.stage === 'lobby',
    isStarter: (chat, ids) => Boolean(games.get(chat)) && same(games.get(chat).starter, ids),
    isIn: (chat, ids) => Boolean(games.get(chat)?.players.some(player => same(player.ids, ids))),
    stakeOf: chat => games.get(chat)?.stake ?? null,
    /** Opens a race. Whoever calls this knows that the coins are there. */
    open(chat, ids, name, stake, horse = null) {
      const game = { stage: 'lobby', stake, starter: ids, players: [], step: 0, ran: Array(HORSES).fill(0), messageId: null, told: [] }
      games.set(chat, game)
      enter(chat, game, ids, name, horse)
      game.post = tell(chat, poster(game)).catch(() => null)
      game.post.then(sent => {
        game.messageId = sent?.key?.id ?? null
        // Nobody can react to a message that never arrived.
        if (!game.messageId && games.get(chat) === game && game.stage === 'lobby') this.stop(chat)
      })
      after(chat, game, HORSE_LOBBY_MS, () => begin(chat, game))
    },
    /** Gets someone into a race that hasn't started, or moves them to another horse. */
    join(chat, ids, name, horse = null) {
      const game = games.get(chat)
      if (game?.stage !== 'lobby') return
      const mine = game.players.find(player => same(player.ids, ids))
      if (mine) {
        if (!horse || mine.horse === horse) return
        mine.horse = horse
      } else enter(chat, game, ids, name, horse)
      if (game.stage === 'lobby') change(chat, game.post, poster(game))
    },
    /** A reaction joins, a number from 1️⃣ to 5️⃣ picks the horse, and taking it away gives the coins back. */
    reacted(chat, ids, name, messageId, emoji) {
      const game = games.get(chat)
      if (game?.stage !== 'lobby' || !game.messageId || messageId !== game.messageId) return false
      const mine = game.players.find(player => same(player.ids, ids)), horse = Number(KEYCAP.exec(emoji ?? '')?.[1]) || null
      if (!emoji) {
        if (!mine || same(game.starter, ids)) return true
        game.players = game.players.filter(player => player !== mine)
        stakes.refund(chat, ids)
        change(chat, game.post, poster(game))
        return true
      }
      if (!mine && game.stake > most(ids)) {
        if (!same(game.told, ids)) { game.told.push(...ids); tell(chat, LINES.stakeOverRank(tag(ids[0]), most(ids)), [{ ids }]).catch(() => null) }
        return true
      }
      const have = mine ? game.stake : coins.balance(chat, ids)
      if (have < game.stake) {
        if (!same(game.told, ids)) { game.told.push(...ids); tell(chat, LINES.horsePoor(tag(ids[0]), have, game.stake), [{ ids }]).catch(() => null) }
        return true
      }
      this.join(chat, ids, name, horse)
      return true
    },
    /** Starts without waiting for the rest of the time. */
    go(chat) { if (this.isLobby(chat)) begin(chat, games.get(chat)) },
    /** Ends it, and everyone gets their coins back. */
    stop(chat) {
      games.delete(chat)
      stakes.refund(chat)
    }
  }
}
