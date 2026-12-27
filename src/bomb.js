import { randomInt } from 'node:crypto'
import { CATEGORIES, findThing } from './things.js'
import { LINES } from './voice.js'

const LOBBY_MS = 60_000
const MOST = 8
const HEARTS = 2
/** How long a bomb burns in the first round: at least the first number, and at most both together. */
const FUSE_MS = [20_000, 25_000]
const FASTER = 0.88
const SHORTEST_MS = 10_000
/** Messages take a moment, so nobody gets a bomb that's already going off. */
const FAIR_MS = 4000
const BREAK_MS = 4000
const PER_ANSWER = 5
const WINNER = 50
const BEAT_BOT = 20

const same = (ids, others) => ids.some(id => others.includes(id))
const tagOf = ({ ids, bot }) => bot ? 'me' : `@${ids[0].split('@')[0]}`

/**
 * Hot potato with words: whoever holds the bomb names something from the category, and it goes to the next one. Nobody knows when it goes off.
 * No AI. `say(chat, { text, mentions })` sends something, and `pay(chat, ids, amount)` returns how many coins someone really got.
 */
export function createBomb({ say, pay, random = randomInt, later = setTimeout, now = Date.now }) {
  const games = new Map()
  /** Does something later, unless the game is over by then. */
  const after = (chat, game, ms, act) => { later(() => { if (games.get(chat) === game) act() }, ms)?.unref?.() }
  const tell = (chat, text, about = []) => say(chat, { text, mentions: about.filter(({ bot }) => !bot).map(({ ids }) => ids[0]) })
  const alive = game => game.players.filter(({ hearts }) => hearts > 0)
  const nextTo = (game, player) => {
    const { players } = game, at = players.indexOf(player)
    return [...players.slice(at + 1), ...players.slice(0, at + 1)].find(({ hearts }) => hearts > 0)
  }
  const player = (ids, name, bot = false) => ({ ids, name, bot, hearts: HEARTS, right: 0 })

  function begin(chat, game) {
    game.lobby = false
    // Nobody has to play alone.
    if (game.players.length < 2) game.players.push(player([], 'me', true))
    round(chat, game, game.players[random(game.players.length)])
  }

  function round(chat, game, first) {
    const left = CATEGORIES.filter(({ name }) => !game.had.includes(name)), category = (left.length ? left : CATEGORIES)[random(left.length || CATEGORIES.length)]
    game.had.push(category.name)
    Object.assign(game, { category, used: new Set(), number: game.number + 1 })
    game.until = now() + Math.max(SHORTEST_MS, (FUSE_MS[0] + random(FUSE_MS[1])) * FASTER ** (game.number - 1))
    game.holder = first
    burn(chat, game, game.number)
    tell(chat, LINES.bombRound(game.number, category.name, tagOf(first), first.bot), [first])
    think(chat, game)
  }

  /** Waits for the bomb. It may have been put off a little by the time it should go off. */
  function burn(chat, game, number) {
    after(chat, game, Math.max(0, game.until - now()), () => {
      if (game.number !== number || !game.holder) return
      if (game.until > now()) return burn(chat, game, number)
      const loser = game.holder
      loser.hearts--
      game.holder = null
      const rest = alive(game)
      tell(chat, LINES.bombBoom(tagOf(loser), loser.bot, loser.hearts), [loser])
      if (rest.length > 1) return after(chat, game, BREAK_MS, () => round(chat, game, nextTo(game, loser)))
      finish(chat, game, rest[0])
    })
  }

  function pass(chat, game, thing) {
    game.used.add(thing)
    game.holder.right++
    game.turn++
    // Everything there is has been said, which only a short list or very smart people can manage.
    if (game.used.size === game.category.items.length) {
      const next = nextTo(game, game.holder)
      game.holder = null
      tell(chat, LINES.bombEmpty(thing))
      return after(chat, game, BREAK_MS, () => round(chat, game, next))
    }
    game.holder = nextTo(game, game.holder)
    game.until = Math.max(game.until, now() + FAIR_MS)
    tell(chat, LINES.bombPass(thing, tagOf(game.holder), game.holder.bot, game.category.name), [game.holder])
    think(chat, game)
  }

  /** The bot's own turn. It takes a moment, and sometimes nothing comes to mind. */
  function think(chat, game) {
    if (!game.holder.bot || random(100) < 15) return
    const { turn, number } = game
    after(chat, game, 2000 + random(4500), () => {
      if (game.turn !== turn || game.number !== number || !game.holder?.bot) return
      const left = game.category.items.filter(item => !game.used.has(item))
      pass(chat, game, left[random(left.length)])
    })
  }

  function finish(chat, game, winner) {
    games.delete(chat)
    const people = game.players.filter(({ bot }) => !bot)
    const paid = people.map(person => {
      const prize = person.right * PER_ANSWER + (person !== winner || !person.right ? 0 : people.length > 1 ? WINNER : BEAT_BOT)
      return { tag: tagOf(person), person, coins: prize ? pay(chat, person.ids, prize) : 0 }
    })
    tell(chat, LINES.bombWon(tagOf(winner), winner.bot, paid), [winner, ...people.filter(person => person !== winner)])
  }

  return {
    isOn: chat => games.has(chat),
    /** Opens a game others can join. With `alone`, the bot is in, and it starts right away. */
    open(chat, ids, name, { alone = false } = {}) {
      const game = { lobby: true, starter: ids, players: [player(ids, name)], had: [], number: 0, turn: 0, holder: null }
      games.set(chat, game)
      if (alone) return begin(chat, game)
      tell(chat, LINES.bombLobby(LOBBY_MS / 1000, MOST))
      after(chat, game, LOBBY_MS, () => { if (game.lobby) begin(chat, game) })
    },
    isLobby: chat => Boolean(games.get(chat)?.lobby),
    isStarter: (chat, ids) => Boolean(games.get(chat)) && same(games.get(chat).starter, ids),
    /** Starts without waiting for the rest of the minute. */
    go(chat) { if (games.get(chat)?.lobby) begin(chat, games.get(chat)) },
    stop: chat => games.delete(chat),
    /** Whether a plain message is part of the game: "in" while people can join, and short answers from whoever holds the bomb. */
    isInput(chat, ids, text) {
      const game = games.get(chat)
      if (!game) return false
      if (game.lobby) return /^\s*(?:i'?m )?(?:in|join|me|\+1)\s*[.!]*\s*$/i.test(text) && !game.players.some(each => same(each.ids, ids))
      return Boolean(game.holder) && same(game.holder.ids, ids) && !/^\s*[/#]/.test(text) && text.trim().split(/\s+/).length <= 6
    },
    /** Plays such a message. Returns the emoji to react with, or nothing when the bot answers in words. */
    play(chat, ids, name, text) {
      if (!this.isInput(chat, ids, text)) return null
      const game = games.get(chat)
      if (game.lobby) {
        game.players.push(player(ids, name))
        if (game.players.length === MOST) begin(chat, game)
        return '✅'
      }
      const thing = findThing(game.category, text, game.used)
      if (!thing) return '❌'
      if (game.used.has(thing)) return '🔁'
      pass(chat, game, thing)
      return null
    }
  }
}

/** The commands around it. */
export function bombCommands({ request, args, chatId, say, chat, bomb }) {
  const { sender, isOwner, name = '' } = request
  return {
    async bomb() {
      if (!chat.isGroup) return say(LINES.groupsOnly)
      const word = args.toLowerCase()
      if (word === 'help') return say(LINES.bombHelp)
      if (bomb.isOn(chatId)) {
        const mine = bomb.isStarter(chatId, sender) || isOwner
        if (/^(?:stop|end|quit)$/.test(word)) {
          if (!mine && !(await chat.group()).isAdmin(sender)) return say(LINES.hangNotYours)
          bomb.stop(chatId)
          return say(LINES.bombStopped)
        }
        if (bomb.isLobby(chatId) && /^(?:go|start)$/.test(word) && mine) return bomb.go(chatId)
        return say(bomb.isLobby(chatId) ? LINES.bombJoin : LINES.bombOn)
      }
      if (/^(?:stop|end|quit)$/.test(word)) return say(LINES.bombNone)
      bomb.open(chatId, sender, name, { alone: /^(?:me|bot|solo|alone|you)$/.test(word) })
    }
  }
}
