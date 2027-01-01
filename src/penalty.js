import { randomInt } from 'node:crypto'
import { tag } from './fun.js'
import { LINES } from './voice.js'

/** How long a challenge waits, and how long both have for one kick. */
export const ASK_MS = 60_000, KICK_MS = 60_000
export const PENALTY_PRIZE = 450
export const KICKS = 5
/** Still level after this many each, and it's a draw. */
const MOST_KICKS = 10
/** A shootout someone walked away from only counts when it had really begun. */
const REAL_GAME = 4
const CORNERS = { left: 0, l: 0, 1: 0, middle: 1, mid: 1, centre: 1, center: 1, m: 1, c: 1, 2: 1, right: 2, r: 2, 3: 2 }

const same = (ids, others) => ids.some(id => others.includes(id))
const clean = name => (name ?? '').replace(/[*_~`]/g, '').trim() || 'someone'
/** 0, 1 or 2 for left, middle or right, or nothing when a message isn't about that. */
export const cornerOf = text => {
  const word = String(text ?? '').trim().toLowerCase().replace(/[.!]+$/, '')
  return Object.hasOwn(CORNERS, word) ? CORNERS[word] : null
}
/** Who has won after these kicks: 0 or 1, 'draw', or null while it's still open. `goals` has one list per player. */
export function winnerOf(goals) {
  const [a, b] = goals.map(list => list.filter(Boolean).length), left = goals.map(list => Math.max(0, KICKS - list.length))
  if (a > b + left[1]) return 0
  if (b > a + left[0]) return 1
  // Level after five each: one more each until somebody is ahead.
  if (goals[0].length === goals[1].length && goals[0].length >= KICKS) return a !== b ? (a > b ? 0 : 1) : goals[0].length >= MOST_KICKS ? 'draw' : null
  return null
}

/**
 * A penalty shootout between two people in a group. One asks, the other one reacts, and then they take turns: for each kick
 * both send the bot a corner in private, one to shoot at and one to dive to.
 * `heard(ids, text)` takes a private message, and `pay(chat, ids, amount)` returns how many coins someone really got.
 */
export function createPenalty({ say, pay, link = () => '', mark = () => {}, beat = () => {}, random = randomInt, later = setTimeout }) {
  const games = new Map()
  const after = (chat, game, ms, act) => {
    const step = game.step
    later(() => { if (games.get(chat) === game && game.step === step) act() }, ms)?.unref?.()
  }
  const about = players => players.map(({ ids }) => ids[0])
  const tell = (chat, text, players = []) => Promise.resolve(say(chat, { text, mentions: about(players) })).catch(error => { console.error('Could not send a message:', error.message); return null })
  /** Whose kick it is, and who's in goal. */
  const roles = game => [game.players[game.turn], game.players[1 - game.turn]]
  const scores = game => game.players.map(({ name }, at) => ({ name, goals: game.goals[at] }))

  function won(chat, game, winner) {
    const coins = pay(chat, winner.ids, PENALTY_PRIZE)
    beat(chat, 'penalty', [winner], game.players.filter(player => player !== winner))
    // Two friends could play this all day, so only the ones that pay count for the boards.
    if (coins) {
      for (const player of game.players) mark(chat, player.ids, player.name, 'played:penalty')
      for (const what of ['penaltyWins', 'won:penalty']) mark(chat, winner.ids, winner.name, what)
    }
    return coins
  }

  /** Asks for the next kick, after saying what happened in the last one. */
  function ask(chat, game, news) {
    const [shooter, keeper] = roles(game), step = game.step
    game.picks = [null, null]
    game.stage = 'play'
    tell(chat, LINES.penaltyKick({ news, shooter: tag(shooter.ids[0]), keeper: tag(keeper.ids[0]), sudden: game.goals[game.turn].length >= KICKS, seconds: KICK_MS / 1000, link: link() }), [shooter, keeper]).then(() => {
      // Their time starts once they can see it.
      if (games.get(chat) === game && game.step === step) after(chat, game, KICK_MS, () => walkOff(chat, game))
    })
  }

  /** Time's up and somebody never picked. */
  function walkOff(chat, game) {
    games.delete(chat)
    const [shooter, keeper] = roles(game), [shot, dive] = game.picks
    if (shot === null && dive === null) return void tell(chat, LINES.penaltyNone([tag(shooter.ids[0]), tag(keeper.ids[0])]), [shooter, keeper])
    const [late, winner] = shot === null ? [shooter, keeper] : [keeper, shooter]
    const coins = game.goals.flat().length >= REAL_GAME ? won(chat, game, winner) : null
    tell(chat, LINES.penaltyLeft(tag(late.ids[0]), tag(winner.ids[0]), coins), [late, winner])
  }

  function kick(chat, game) {
    const [shooter, keeper] = roles(game), [shot, dive] = game.picks, isGoal = shot !== dive
    game.goals[game.turn].push(isGoal)
    game.step++
    const news = LINES.penaltyShot({ shooter: shooter.name, keeper: keeper.name, shot, dive, isGoal, scores: scores(game) })
    const end = winnerOf(game.goals)
    if (end === null) {
      game.turn = 1 - game.turn
      return ask(chat, game, news)
    }
    games.delete(chat)
    if (end === 'draw') return void tell(chat, `${news}\n\n${LINES.penaltyDraw}`)
    const winner = game.players[end]
    tell(chat, `${news}\n\n${LINES.penaltyWon(tag(winner.ids[0]), won(chat, game, winner))}`, [winner])
  }

  function start(chat, game, opponent) {
    const players = [game.from, opponent]
    Object.assign(game, { stage: 'play', step: game.step + 1, players: random(2) ? players : players.reverse(), goals: [[], []], turn: 0 })
    game.post?.then(sent => sent?.key && say(chat, { text: LINES.penaltyIn([game.from.name, opponent.name]), edit: sent.key })).catch(error => console.error('Could not change a message:', error.message))
    ask(chat, game, null)
  }
  const mayTake = (game, ids) => !same(game.from.ids, ids) && (!game.to || same(game.to, ids))

  return {
    isOn: chat => games.has(chat),
    isStarter: (chat, ids) => { const game = games.get(chat); return Boolean(game) && (same(game.from.ids, ids) || Boolean(game.players?.some(player => same(player.ids, ids)))) },
    stop: chat => games.delete(chat),
    /** Asks one person, or everyone when `to` is null. */
    challenge(chat, ids, name, to = null) {
      const game = { stage: 'asked', step: 0, from: { ids, name: clean(name) }, to, messageId: null }
      games.set(chat, game)
      game.post = Promise.resolve(say(chat, { text: LINES.penaltyAsk(clean(name), to && tag(to[0]), ASK_MS / 1000), ...(to && { mentions: [to[0]] }) }))
      game.post.then(sent => {
        game.messageId = sent?.key?.id ?? null
        if (!game.messageId && games.get(chat) === game && game.stage === 'asked') games.delete(chat)
      })
      after(chat, game, ASK_MS, () => { games.delete(chat); say(chat, { text: LINES.penaltyNobody(game.from.name) }) })
    },
    reacted(chat, ids, name, messageId, emoji) {
      const game = games.get(chat)
      if (game?.stage !== 'asked' || !game.messageId || messageId !== game.messageId || !emoji || !mayTake(game, ids)) return false
      start(chat, game, { ids, name: clean(name) })
      return true
    },
    /** "/penalty yes". Returns whether there was something to say yes to. */
    accept(chat, ids, name) {
      const game = games.get(chat)
      if (game?.stage !== 'asked' || !mayTake(game, ids)) return false
      start(chat, game, { ids, name: clean(name) })
      return true
    },
    /** "/penalty no", from the one who was asked. */
    refuse(chat, ids) {
      const game = games.get(chat)
      return game?.stage === 'asked' && Boolean(game.to) && same(game.to, ids) ? games.delete(chat) : false
    },
    /** A private message. Returns what to answer when it was a corner for a kick, and otherwise nothing. */
    heard(ids, text) {
      const corner = cornerOf(text)
      if (corner === null) return null
      for (const [chat, game] of games) {
        if (game.stage !== 'play') continue
        const at = game.players.findIndex(player => same(player.ids, ids))
        if (at < 0) continue
        const role = at === game.turn ? 0 : 1
        if (game.picks[role] !== null) return LINES.penaltyPicked
        game.picks[role] = corner
        const answer = LINES.penaltyLocked(role === 0, corner)
        if (game.picks.every(pick => pick !== null)) kick(chat, game)
        return answer
      }
      return null
    }
  }
}
