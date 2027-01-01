import { pictured } from './board.js'
import { randomInt } from 'node:crypto'
import { CATEGORIES, findThing, simple } from './things.js'
import { LINES } from './voice.js'

const LOBBY_MS = 60_000
/** With just one person and the bot in it, there's only a moment left for others to hop in. */
const DUEL_MS = 10_000
const MOST = 8
const HEARTS = 2
/** How long a bomb burns in the first round: at least the first number, and at most both together. */
const FUSE_MS = [20_000, 25_000]
const FASTER = 0.88
const SHORTEST_MS = 10_000
/** Messages take a moment, so nobody gets a bomb that's already going off. */
const FAIR_MS = 4000
/** How often it looks whether a message that waits in line is out by now. */
const CHECK_MS = 500
const BREAK_MS = 4000
const PER_ANSWER = 80
/** How often per turn someone's answer gets a second look, so typing nonsense doesn't cost anything. */
const CHECKS = 3
const WINNER = 750
const BEAT_BOT = 300

const same = (ids, others) => ids.some(id => others.includes(id))
const tagOf = ({ ids, bot }) => bot ? 'me' : `@${ids[0].split('@')[0]}`

/**
 * Hot potato with words: whoever holds the bomb names something from the category, and it goes to the next one. Nobody knows when it goes off.
 * The lists decide, so it needs no AI. Only for things nobody can list, like movies, `check(category, answer)` has a last look at what isn't on them.
 * `say(chat, { text, mentions })` sends something and returns the sent message, or changes an earlier one with `edit: key`. `pay(chat, ids, amount)` returns how many coins someone really got.
 */
export function createBomb({ say, draw, pay, check = async () => false, mark = () => {}, beat = () => {}, random = randomInt, later = setTimeout, now = Date.now }) {
  const games = new Map()
  /** Does something later, unless the game is over by then. */
  const after = (chat, game, ms, act) => { later(() => { if (games.get(chat) === game) act() }, ms)?.unref?.() }
  const tell = (chat, text, about = [], board) => {
    const content = { text, mentions: about.filter(({ bot }) => !bot).map(({ ids }) => ids[0]) }
    return board && draw ? pictured(content, draw, board).then(message => say(chat, message)) : say(chat, content)
  }
  const alive = game => game.players.filter(({ hearts }) => hearts > 0)
  const nextTo = (game, player) => {
    const { players } = game, at = players.indexOf(player)
    return [...players.slice(at + 1), ...players.slice(0, at + 1)].find(({ hearts }) => hearts > 0)
  }
  const player = (ids, name, bot = false) => ({ ids, name, bot, hearts: HEARTS, right: 0 })

  /** The message people join with, always with who's in. Changed instead of sent again. */
  const poster = game => LINES.bombLobby({ names: game.players.map(({ name }) => name.replace(/[*_~]/g, '').trim() || 'someone'), seconds: Math.max(1, Math.round((Math.min(game.closes, game.duel || Infinity) - now()) / 1000)), most: MOST, open: game.lobby, withBot: game.players.some(({ bot }) => bot) })
  async function repaint(chat, game) {
    const sent = await game.post
    if (sent?.key) await say(chat, { text: poster(game), edit: sent.key })
  }
  /** Lets someone in, and starts when it's full. */
  function enter(chat, game, someone) {
    game.players.push(someone)
    if (game.players.length === MOST) begin(chat, game)
    else repaint(chat, game)
  }

  function begin(chat, game) {
    game.lobby = false
    // Nobody has to play alone.
    if (game.players.length < 2) game.players.push(player([], 'me', true))
    if (game.post) repaint(chat, game)
    round(chat, game, game.players[random(game.players.length)])
  }

  function round(chat, game, first) {
    const left = CATEGORIES.filter(({ name }) => !game.had.includes(name)), category = (left.length ? left : CATEGORIES)[random(left.length || CATEGORIES.length)]
    game.had.push(category.name)
    Object.assign(game, { category, used: new Set(), checks: 0, number: game.number + 1 })
    game.until = now() + Math.max(SHORTEST_MS, (FUSE_MS[0] + random(FUSE_MS[1])) * FASTER ** (game.number - 1))
    game.holder = first
    burn(chat, game, game.number)
    hand(chat, game, LINES.bombRound(game.number, category.name, tagOf(first), first.bot))
    think(chat, game)
  }

  /** Tells whoever has the bomb now. With a lot going on the message may wait in line, and it can't go off before they know. */
  function hand(chat, game, text) {
    const sending = tell(chat, text, [game.holder])
    if (typeof sending?.then !== 'function') return
    game.sending = sending
    const isOut = () => {
      if (game.sending !== sending) return
      game.sending = null
      game.until = Math.max(game.until, now() + FAIR_MS)
    }
    sending.then(isOut, isOut)
  }

  /** Waits for the bomb. It may have been put off a little by the time it should go off. */
  function burn(chat, game, number) {
    after(chat, game, Math.max(0, game.until - now()), () => {
      if (game.number !== number || !game.holder) return
      if (game.sending) return after(chat, game, CHECK_MS, () => burn(chat, game, number))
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
    game.checks = 0
    // Everything there is has been said, which only a short list or very smart people can manage.
    if (game.category.items.every(item => game.used.has(item))) {
      const next = nextTo(game, game.holder)
      game.holder = null
      tell(chat, LINES.bombEmpty(thing))
      return after(chat, game, BREAK_MS, () => round(chat, game, next))
    }
    game.holder = nextTo(game, game.holder)
    game.until = Math.max(game.until, now() + FAIR_MS)
    hand(chat, game, LINES.bombPass(thing, tagOf(game.holder), game.holder.bot, game.category.name))
    think(chat, game)
  }

  /** An answer that isn't on the list. It may take a second, and the bomb doesn't wait. */
  async function second(chat, game, text) {
    const { turn, number } = game, thing = text.replace(/[*_~`]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()
    if ([...game.used].some(each => simple(each) === simple(thing))) return '🔁'
    if (!game.category.isOpen || simple(thing).length < 2 || thing.length > 40 || game.checks >= CHECKS) return '❌'
    game.checks++
    const isRight = await check(game.category.name, thing).catch(error => { console.error('Could not check an answer:', error.message); return false })
    if (games.get(chat) !== game || game.turn !== turn || game.number !== number || !game.holder) return null
    if (!isRight) return '❌'
    pass(chat, game, thing)
    return null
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
    if (winner && !winner.bot && winner.right > 0) mark(chat, winner.ids, winner.name, 'bombWins')
    for (const person of people) mark(chat, person.ids, person.name, 'played:bomb')
    if (winner && !winner.bot) mark(chat, winner.ids, winner.name, 'won:bomb')
    if (winner?.right > 0) beat(chat, 'bomb', [winner], people.filter(person => person !== winner))
    const ranked = [...game.players].sort((a, b) => (b === winner) - (a === winner) || b.right - a.right)
    tell(chat, LINES.bombWon(tagOf(winner), winner.bot, paid), [winner, ...people.filter(person => person !== winner)], winner && {
      title: 'bomb survivor', ids: winner.bot ? null : winner.ids,
      rows: ranked.map(person => {
        const coins = paid.find(each => each.person === person)?.coins
        return { name: person.bot ? 'me, the bot' : person.name, value: person.right, note: coins ? `+${coins} coins` : 'named' }
      })
    })
  }

  return {
    isOn: chat => games.has(chat),
    /** Opens a game others can join. With `alone`, the bot is in, and it starts right away. */
    open(chat, ids, name, { alone = false } = {}) {
      const game = { lobby: true, closes: now() + LOBBY_MS, duel: false, starter: ids, messageId: null, players: [player(ids, name)], had: [], number: 0, turn: 0, holder: null }
      games.set(chat, game)
      if (alone) return begin(chat, game)
      game.post = Promise.resolve(tell(chat, poster(game))).then(sent => {
        game.messageId = sent?.key?.id ?? null
        // Nobody can react to a message that never arrived.
        if (!game.messageId && games.get(chat) === game && game.lobby) games.delete(chat)
        return sent
      })
      after(chat, game, LOBBY_MS, () => { if (game.lobby) begin(chat, game) })
    },
    /** Lets people join (or leave if they un-react) by reacting to the lobby message. */
    reacted(chat, ids, name, messageId, emojiText) {
      const game = games.get(chat)
      if (!game?.lobby || !game.messageId || messageId !== game.messageId) return false
      const already = game.players.findIndex(each => !each.bot && same(each.ids, ids))
      if (!emojiText) {
        if (already > 0) { game.players.splice(already, 1); repaint(chat, game) }
        return true
      }
      if (already >= 0) return true
      // With a third one it's no duel any more, so the rest of the minute counts again.
      game.duel = false
      enter(chat, game, player(ids, name))
      return true
    },
    /** The bot joins like anyone else. The list in the message is all it says about it. */
    addBot(chat) {
      const game = games.get(chat)
      if (!game?.lobby || game.players.some(({ bot }) => bot)) return
      game.duel = game.players.length === 1 && now() + DUEL_MS
      if (game.duel) after(chat, game, DUEL_MS, () => { if (game.lobby && game.duel) begin(chat, game) })
      enter(chat, game, player([], 'me', true))
    },
    isLobby: chat => Boolean(games.get(chat)?.lobby),
    isStarter: (chat, ids) => Boolean(games.get(chat)) && same(games.get(chat).starter, ids),
    /** Starts without waiting for the rest of the minute. */
    go(chat) { if (games.get(chat)?.lobby) begin(chat, games.get(chat)) },
    stop: chat => games.delete(chat),
    /** Whether a plain message is part of the game: short answers from whoever holds the bomb. Joining is by reaction. */
    isInput(chat, ids, text) {
      const game = games.get(chat)
      if (!game || game.lobby) return false
      return Boolean(game.holder) && same(game.holder.ids, ids) && !/^\s*[/#]/.test(text) && text.trim().split(/\s+/).length <= 6
    },
    /** Plays such a message. Returns the emoji to react with, or a promise of it, or nothing when the bot answers in words. */
    play(chat, ids, name, text) {
      if (!this.isInput(chat, ids, text)) return null
      const game = games.get(chat)
      const thing = findThing(game.category, text, game.used)
      if (!thing) return second(chat, game, text)
      if (game.used.has(thing)) return '🔁'
      pass(chat, game, thing)
      return null
    }
  }
}

/** Whether a message of the bot's own is about this game. */
export const isBombMessage = text => /^(?:\*💣|💥|🏆 (?:i win\b|@\S+ wins\b)|\*[^*\n]+\* ✓)/u.test(text.trim()) || (Object.values(LINES).includes(text) && /\bbomb\b/i.test(text))

/** Reads "play with me", "you join too" or "tu bhi khel", but not "how do i play this". */
export const wantsCompany = prompt => prompt.length <= 80 && !/\b(?:how|kaise|don'?t|not|mat|can i|should i)\b/i.test(prompt) &&
  /\b(?:play|khel\w*)\b.*\b(?:me|us|too|also|saath|sath)\b|\b(?:you|u|tu|tum|aap)\b.*\b(?:play|join|khel\w*)\b|\bjoin (?:me|us|in|too)\b|^\W*(?:play|join|khel\w*|again|rematch)\W*$/i.test(prompt)

/** The commands around it. */
export function bombCommands({ request, args, chatId, say, chat, bomb, otherGame }) {
  const { sender, isOwner, name = '' } = request
  return {
    async bomb() {
      if (!chat.isGroup) return say(LINES.groupsOnly)
      const word = args.toLowerCase()
      if (word === 'help') return say(LINES.bombHelp)
      if (bomb.isOn(chatId)) {
        const mine = bomb.isStarter(chatId, sender) || isOwner
        if (/^(?:stop|end|quit|cancel)$/.test(word)) {
          if (!mine && !(await chat.group()).isAdmin(sender)) return say(LINES.hangNotYours)
          bomb.stop(chatId)
          return say(LINES.bombStopped)
        }
        if (bomb.isLobby(chatId) && /^(?:go|start)$/.test(word) && mine) return bomb.go(chatId)
        return say(bomb.isLobby(chatId) ? LINES.bombJoin : LINES.bombOn)
      }
      if (/^(?:stop|end|quit|cancel)$/.test(word)) return say(LINES.bombNone)
      const running = otherGame('bomb')
      if (running) return say(LINES.finishFirst(running))
      bomb.open(chatId, sender, name, { alone: /^(?:me|bot|solo|alone|you)$/.test(word) })
    }
  }
}
