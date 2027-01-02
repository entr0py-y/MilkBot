import { randomInt } from 'node:crypto'
import { tag } from './fun.js'
import { potShare } from './lottery.js'
import { LOST } from './money.js'
import { leftOf, spend } from './powers.js'
import { createStakes } from './stakes.js'
import { LINES } from './voice.js'

export const ROULETTE_MIN = 100, ROULETTE_MAX = 5000
export const CHAMBERS = 6
const MOST = 6
const LOBBY_MS = 60_000
export const TURN_MS = 30_000
/** Someone who already missed a turn doesn't keep everyone waiting again. */
const AWAY_MS = 8000
/** How long the bot looks brave before it pulls. */
const BOT_MS = 3000
const PULL = /^\s*(?:pull|shoot|fire|trigger|chala|chalao)\s*[.!]*\s*$/i, RUN = /^\s*(?:run|walk|bhag|bhaag)\s*[.!]*\s*$/i

const same = (ids, others) => ids.some(id => others.includes(id))
const nameOf = player => player.bot ? 'me' : tag(player.ids[0])
const clean = name => (name ?? '').replace(/[*_~`]/g, '').trim() || 'someone'

/**
 * Russian roulette for coins: everyone puts in the same bet, one bullet goes around, and the last one alive takes it all.
 * Running away gives half the bet back. The other half goes into the lottery and never to the winner, or running would be a way around the limit on /give.
 * `say(chat, { text, mentions })` sends something and returns the sent message, or changes an earlier one with `edit: key`.
 */
export function createRoulette({ store, say, coins, lottery = null, mark = () => {}, beat = () => {}, random = randomInt, later = setTimeout, most = () => Infinity }) {
  const games = new Map()
  const stakes = createStakes({ store, coins, what: 'roulette' })

  /** Does something later, unless something else happened in the game by then. */
  const after = (chat, game, ms, act) => {
    const step = ++game.step
    later(() => { if (games.get(chat) === game && game.step === step) act() }, ms)?.unref?.()
  }
  const alive = game => game.players.filter(({ isOut }) => !isOut)
  const people = game => game.players.filter(({ bot }) => !bot)
  const tell = (chat, text, about) => Promise.resolve(say(chat, { text, mentions: [...new Set(about.filter(({ bot }) => !bot).map(({ ids }) => ids[0]))] }))
  const poster = game => LINES.rouletteLobby({ stake: game.stake, names: game.players.map(({ name }) => name), seconds: LOBBY_MS / 1000, most: MOST, open: game.stage === 'lobby' })
  const repaint = (chat, game) => game.post?.then(sent => sent?.key && say(chat, { text: poster(game), edit: sent.key })).catch(error => console.error('Could not change a message:', error.message))

  function enter(chat, game, ids, name) {
    stakes.put(chat, ids, game.stake)
    game.players.push({ ids, name: clean(name) })
  }
  const load = game => { game.left = CHAMBERS; game.bullet = random(CHAMBERS) + 1 }

  function begin(chat, game) {
    // Nobody has to die alone.
    if (game.players.length < 2) game.players.push({ ids: [], name: 'me', bot: true })
    game.stage = 'play'
    for (let at = game.players.length - 1; at > 0; at--) { const to = random(at + 1); [game.players[at], game.players[to]] = [game.players[to], game.players[at]] }
    repaint(chat, game)
    game.turn = game.players[0]
    load(game)
    ask(chat, game, LINES.rouletteStart(game.stake * game.players.length))
  }

  /** What just happened, and whose turn it is. Their time only starts once they can see it. */
  function ask(chat, game, news, about = []) {
    const player = game.turn, step = ++game.step
    tell(chat, `${news}\n\n${LINES.rouletteTurn(nameOf(player), game.left, player.bot, Math.floor(game.stake / 2), (player.isAway ? AWAY_MS : TURN_MS) / 1000)}`, [...about, player]).catch(() => null).then(() => {
      if (games.get(chat) !== game || game.step !== step) return
      after(chat, game, player.bot ? BOT_MS : player.isAway ? AWAY_MS : TURN_MS, () => {
        if (!player.bot) player.isAway = true
        pull(chat, game, !player.bot)
      })
    })
  }

  function nextAfter(game, player) {
    const at = game.players.indexOf(player)
    return [...game.players.slice(at + 1), ...game.players.slice(0, at)].find(({ isOut }) => !isOut)
  }

  function pull(chat, game, isLate = false) {
    const player = game.turn, next = nextAfter(game, player), isHit = game.bullet === CHAMBERS - game.left + 1
    game.left--
    const late = isLate ? `${LINES.rouletteLate(nameOf(player))}\n` : ''
    if (!isHit) {
      game.turn = next
      return ask(chat, game, late + LINES.rouletteClick(nameOf(player), player.bot), [player])
    }
    // A vest from the shop takes the bullet, once, and then it goes back in.
    if (!player.bot && leftOf(coins, chat, player.ids, 'vest')) {
      spend(coins, chat, player.ids, 'vest')
      load(game)
      game.turn = next
      return ask(chat, game, late + LINES.rouletteVest(nameOf(player)), [player])
    }
    player.isOut = player.isDead = true
    game.turn = next
    const news = late + LINES.rouletteBang(nameOf(player), player.bot, game.stake)
    if (alive(game).length === 1) return finish(chat, game, news, player)
    load(game)
    ask(chat, game, `${news}\n${LINES.rouletteReload(alive(game).length)}`, [player])
  }

  function run(chat, game) {
    const player = game.turn, back = Math.floor(game.stake / 2)
    player.isOut = true
    game.turn = nextAfter(game, player)
    stakes.settle(chat, player.ids)
    coins.add(chat, player.ids, back, 'roulette ran away')
    lottery?.feed(chat, game.stake - back)
    mark(chat, player.ids, player.name, LOST, game.stake - back)
    const news = LINES.rouletteRan(nameOf(player), back, game.stake - back)
    if (alive(game).length === 1) return finish(chat, game, news, player)
    ask(chat, game, news, [player])
  }

  function finish(chat, game, news, last) {
    const [winner] = alive(game), dead = game.players.filter(({ isDead }) => isDead), humans = people(game)
    const pot = game.stake * (1 + dead.length)
    games.delete(chat)
    stakes.settle(chat)
    if (winner.bot) {
      // Like a lost /bet: some of it comes back to someone. The rest is gone for good.
      if (dead.length) lottery?.feed(chat, potShare(game.stake))
    } else coins.add(chat, winner.ids, pot, 'roulette won')
    for (const { ids, name, bot } of dead) if (!bot) mark(chat, ids, name, LOST, game.stake)
    // Against the bot anyone could play all day, so only games between people count for the boards.
    if (humans.length > 1) {
      for (const { ids, name } of humans) mark(chat, ids, name, 'played:roulette')
      if (dead.length) for (const what of ['rouletteWins', 'won:roulette']) mark(chat, winner.ids, winner.name, what)
      if (dead.length) beat(chat, 'roulette', [winner], humans.filter(person => person !== winner))
    }
    for (const { ids, name } of humans) if (!coins.balance(chat, ids)) mark(chat, ids, name, 'broke')
    const end = winner.bot ? LINES.rouletteMe : dead.length ? LINES.rouletteWon(nameOf(winner), pot, pot - game.stake, coins.balance(chat, winner.ids)) : LINES.rouletteAlone(nameOf(winner), pot)
    tell(chat, `${news}\n\n${end}`, [last, winner]).catch(() => null)
  }

  return {
    isOn: chat => games.has(chat),
    isLobby: chat => games.get(chat)?.stage === 'lobby',
    isStarter: (chat, ids) => Boolean(games.get(chat)) && same(games.get(chat).starter, ids),
    /** Opens a table others can join. With `alone` it's against the bot, right away. Whoever calls this knows that the coins are there. */
    open(chat, ids, name, stake, { alone = false } = {}) {
      const game = { stage: 'lobby', stake, starter: ids, players: [], step: 0, messageId: null, told: [] }
      games.set(chat, game)
      enter(chat, game, ids, name)
      if (alone) return begin(chat, game)
      game.post = tell(chat, poster(game), []).catch(() => null)
      game.post.then(sent => {
        game.messageId = sent?.key?.id ?? null
        // Nobody can react to a message that never arrived.
        if (!game.messageId && games.get(chat) === game && game.stage === 'lobby') this.stop(chat)
      })
      after(chat, game, LOBBY_MS, () => begin(chat, game))
    },
    /** Joining is by reaction, and taking it away gives the coins back. */
    reacted(chat, ids, name, messageId, emoji) {
      const game = games.get(chat)
      if (game?.stage !== 'lobby' || !game.messageId || messageId !== game.messageId) return false
      const mine = game.players.find(player => same(player.ids, ids))
      if (!emoji) {
        if (!mine || same(game.starter, ids)) return true
        game.players = game.players.filter(player => player !== mine)
        stakes.refund(chat, ids)
        repaint(chat, game)
        return true
      }
      if (mine) return true
      if (game.stake > most(ids)) {
        if (!same(game.told, ids)) { game.told.push(...ids); tell(chat, LINES.stakeOverRank(tag(ids[0]), most(ids)), [{ ids }]).catch(() => null) }
        return true
      }
      const have = coins.balance(chat, ids)
      if (have < game.stake) {
        if (!same(game.told, ids)) { game.told.push(...ids); tell(chat, LINES.roulettePoor(tag(ids[0]), have, game.stake), [{ ids }]).catch(() => null) }
        return true
      }
      enter(chat, game, ids, name)
      if (game.players.length === MOST) begin(chat, game)
      else repaint(chat, game)
      return true
    },
    /** Starts without waiting for the rest of the minute. */
    go(chat) { if (this.isLobby(chat)) begin(chat, games.get(chat)) },
    /** Ends it without a winner, so everyone gets back what's still in. */
    stop(chat) {
      games.delete(chat)
      stakes.refund(chat)
    },
    /** Whether a plain message is a move: "pull" or "run" from whoever has the gun. */
    isMove(chat, ids, text) {
      const game = games.get(chat)
      return game?.stage === 'play' && !game.turn.bot && same(game.turn.ids, ids) && (PULL.test(text) || RUN.test(text))
    },
    /** Plays a move. Returns an emoji to react with when it isn't allowed, and otherwise nothing, because the next message says it all. */
    move(chat, ids, text) {
      if (!this.isMove(chat, ids, text)) return null
      const game = games.get(chat)
      game.turn.isAway = false
      if (PULL.test(text)) { pull(chat, game); return null }
      // With one chamber left everyone knows where the bullet is.
      if (game.left === 1) return '❌'
      run(chat, game)
      return null
    }
  }
}
