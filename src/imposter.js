import { createHash, randomInt } from 'node:crypto'
import { WORD_PAIRS } from './content.js'
import { tag } from './fun.js'
import { LINES } from './voice.js'

const LOBBY_MS = 60_000
/** How long people who never wrote to the bot have to do that. */
const READY_MS = 60_000
const CLUE_MS = 45_000
const VOTE_MS = 60_000
export const LEAST = 3
/** A poll holds 12, and nobody wants to wait for more clues than this. */
export const MOST = 10
/** With only a few people, one clue each says too little. */
const SMALL = 4
const CLUE_WORDS = 6
/** For everyone who voted for the imposter when they're caught, and for the imposter when they get away. */
export const CAUGHT_PRIZE = 450, ESCAPE_PRIZE = 900
/** How many of the pairs have to come up before one may come again. */
const REST = 0.7
/** What people say while they think. It isn't a clue. */
const THINKING = /^(?:wait+|ruk+o*|ek (?:min|sec)|one sec|1 (?:min|sec)|h+m+|u+h*m+|ok+|okay|lol+|haha+|bruh|bro|kya|what|wtf|idk)\W*$/i

const same = (ids, others) => ids.some(id => others.includes(id))
const simple = text => text.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
const hashOf = option => createHash('sha256').update(option).digest('hex')

/**
 * Everyone gets the same word in private, except one person who gets one that's close to it. Nobody is told who. Everyone gives clues, and then votes.
 * `say(chat, content)` sends something and returns the sent message, or changes an earlier one with `edit: key`. `dm(ids, text)` returns nothing when it
 * didn't arrive, and `knows(ids)` is whether someone ever wrote to the bot in private: it never writes first, because WhatsApp limits numbers that do.
 * `pay(chat, ids, amount)` returns how many coins someone really got.
 */
export function createImposter({ say, dm, knows = () => true, link = () => '', pay, mark = () => {}, beat = () => {}, random = randomInt, later = setTimeout, now = Date.now }) {
  const games = new Map(), used = new Map()
  /** Does something later, unless the game is over or further along by then. */
  const after = (chat, game, ms, act) => {
    const step = game.step
    later(() => { if (games.get(chat) === game && game.step === step) act() }, ms)?.unref?.()
  }
  /** Goes on to the next part, so whatever was still waiting for the last one doesn't happen any more. */
  const enter = (game, stage) => { game.stage = stage; game.step++ }
  const tell = async (chat, text, about = []) => say(chat, { text, ...(about.length && { mentions: about.map(({ ids }) => ids[0]) }) })
  const isOn = (chat, game, step) => games.get(chat) === game && game.step === step

  const poster = game => LINES.imposterLobby({ names: game.players.map(({ name }) => name), seconds: Math.max(1, Math.round((game.closes - now()) / 1000)), least: LEAST, most: MOST, open: game.stage === 'lobby' })
  async function repaint(chat, game) {
    const sent = await game.post
    if (sent?.key) await say(chat, { text: poster(game), edit: sent.key })
  }
  const cancel = (chat, line) => { games.delete(chat); tell(chat, line) }

  /** Everyone has to have written to the bot before the words go out, so nobody can tell from who's missing who the odd one is. */
  function gather(chat, game) {
    if (game.players.length < LEAST) return cancel(chat, LINES.imposterFew(LEAST))
    enter(game, 'ready')
    repaint(chat, game)
    for (const player of game.players) player.ready = knows(player.ids)
    const missing = game.players.filter(({ ready }) => !ready)
    if (!missing.length) return deal(chat, game)
    tell(chat, LINES.imposterWrite(missing.map(({ ids }) => tag(ids[0])), READY_MS / 1000, link()), missing)
    after(chat, game, READY_MS, () => {
      game.players = game.players.filter(({ ready }) => ready)
      if (game.players.length < LEAST) return cancel(chat, LINES.imposterFew(LEAST))
      deal(chat, game)
    })
  }

  function pickPair(chat) {
    const recent = used.get(chat) ?? [], fresh = WORD_PAIRS.map((_, at) => at).filter(at => !recent.includes(at)), at = fresh[random(fresh.length)]
    used.set(chat, [...recent, at].slice(-Math.floor(WORD_PAIRS.length * REST)))
    return random(2) ? WORD_PAIRS[at] : [...WORD_PAIRS[at]].reverse()
  }

  async function deal(chat, game) {
    enter(game, 'deal')
    const { step } = game
    const [word, other] = pickPair(chat), odd = game.players[random(game.players.length)]
    Object.assign(game, { word, other, odd })
    for (const player of game.players) player.word = player === odd ? other : word
    // In a new order, or whoever started it would always go first.
    for (let at = game.players.length - 1; at > 0; at--) { const to = random(at + 1), { players } = game; [players[at], players[to]] = [players[to], players[at]] }
    const arrived = await Promise.all(game.players.map(player => Promise.resolve(dm(player.ids, LINES.imposterWord(player.word))).catch(() => null)))
    if (!isOn(chat, game, step)) return
    game.players = game.players.filter((_, at) => arrived[at])
    // Without the odd one there is nobody to find.
    if (game.players.length < LEAST || !game.players.includes(odd)) return cancel(chat, LINES.imposterNoDm)
    game.rounds = game.players.length <= SMALL ? 2 : 1
    game.turn = -1
    next(chat, game)
  }

  /** Asks the next one for a clue. The time only starts once they can see it. */
  async function next(chat, game) {
    game.turn++
    if (game.turn === game.rounds * game.players.length) return vote(chat, game)
    enter(game, 'clues')
    const { step } = game, player = game.players[game.turn % game.players.length]
    game.holder = player
    await tell(chat, LINES.imposterClue({ who: tag(player.ids[0]), round: Math.floor(game.turn / game.players.length) + 1, rounds: game.rounds, seconds: CLUE_MS / 1000, isFirst: !game.turn }), [player])
    if (isOn(chat, game, step)) after(chat, game, CLUE_MS, () => next(chat, game))
  }

  async function vote(chat, game) {
    enter(game, 'vote')
    const { step } = game
    game.holder = null
    game.options = game.players.map(({ name }, at) => `${at + 1}. ${name}`)
    await tell(chat, LINES.imposterClues(game.players.map(({ name, clues }) => ({ name, clues })), VOTE_MS / 1000))
    if (!isOn(chat, game, step)) return
    const poll = await say(chat, { poll: { name: LINES.imposterPoll, values: game.options, selectableCount: 1 } })
    if (!isOn(chat, game, step)) return
    game.pollId = poll?.key?.id ?? null
    after(chat, game, VOTE_MS, () => reveal(chat, game))
  }

  function reveal(chat, game) {
    games.delete(chat)
    const { players, odd, word, other } = game
    const votesFor = player => players.filter(({ vote }) => vote === player).length
    const against = votesFor(odd), isCaught = against > 0 && players.every(player => player === odd || votesFor(player) < against)
    const winners = isCaught ? players.filter(({ vote }) => vote === odd) : [odd]
    const paid = winners.map(player => ({ name: player.name, coins: pay(chat, player.ids, isCaught ? CAUGHT_PRIZE : ESCAPE_PRIZE) }))
    for (const player of players) mark(chat, player.ids, player.name, 'played:imposter')
    for (const player of winners) { mark(chat, player.ids, player.name, 'imposterWins'); mark(chat, player.ids, player.name, 'won:imposter') }
    beat(chat, 'imposter', winners, isCaught ? [odd] : players.filter(player => player !== odd))
    tell(chat, LINES.imposterEnd({ who: tag(odd.ids[0]), isCaught, word, other, votes: players.map(player => ({ name: player.name, count: votesFor(player) })).filter(({ count }) => count).sort((a, b) => b.count - a.count), paid }), [odd])
  }

  /** Someone's vote, or none any more. Nobody can vote for themselves, and the last one counts. */
  function cast(chat, game, player, at) {
    const chosen = game.players[at] ?? null
    player.vote = chosen === player ? null : chosen
    if (game.players.every(({ vote }) => vote)) reveal(chat, game)
  }

  return {
    isOn: chat => games.has(chat),
    isLobby: chat => games.get(chat)?.stage === 'lobby',
    isStarter: (chat, ids) => Boolean(games.get(chat)) && same(games.get(chat).starter, ids),
    stop: chat => games.delete(chat),
    /** Opens a game people join with a reaction. Whoever opens it is in. */
    open(chat, ids, name) {
      const game = { stage: 'lobby', step: 0, starter: ids, closes: now() + LOBBY_MS, messageId: null, players: [{ ids, name, clues: [], vote: null }] }
      games.set(chat, game)
      game.post = Promise.resolve(tell(chat, poster(game))).then(sent => {
        game.messageId = sent?.key?.id ?? null
        // Nobody can react to a message that never arrived.
        if (!game.messageId && games.get(chat) === game) games.delete(chat)
        return sent
      })
      after(chat, game, LOBBY_MS, () => gather(chat, game))
    },
    /** Starts without waiting for the rest of the minute. Returns whether there are enough people. */
    go(chat) {
      const game = games.get(chat)
      if (game?.stage !== 'lobby' || game.players.length < LEAST) return false
      gather(chat, game)
      return true
    },
    /** A reaction to the first message lets people in, and taking it back lets them out again. */
    reacted(chat, ids, name, messageId, emoji) {
      const game = games.get(chat)
      if (game?.stage !== 'lobby' || !game.messageId || messageId !== game.messageId || !ids.length) return false
      const at = game.players.findIndex(player => same(player.ids, ids))
      if (Boolean(emoji) === at >= 0) return true
      if (emoji) game.players.push({ ids, name: name.replace(/[*_~`]/g, '').trim() || 'someone', clues: [], vote: null })
      else if (at > 0) game.players.splice(at, 1)
      else return true
      if (game.players.length === MOST) gather(chat, game)
      else repaint(chat, game)
      return true
    },
    /** What someone sends in private. Returns what to answer, or null when it's about something else. */
    heard(ids, text) {
      for (const [chat, game] of games) {
        const player = game.players.find(player => same(player.ids, ids))
        if (!player) continue
        if (game.stage === 'ready' && !player.ready) {
          player.ready = true
          if (game.players.every(({ ready }) => ready)) deal(chat, game)
          // A command still gets its own answer.
          return /^\s*\//.test(text) ? null : LINES.imposterReady
        }
        if (player.word && /^\W*(?:my |what'?s my |mera )?word\W*$/i.test(text)) return LINES.imposterWord(player.word)
      }
      return null
    },
    /** Whether a plain message in the group is part of the game: a short clue from whoever's turn it is, or the number of someone to vote for. */
    isInput(chat, ids, text) {
      const game = games.get(chat), said = text.trim()
      if (game?.stage === 'clues') return same(game.holder.ids, ids) && Boolean(simple(said)) && !/^[/#]/.test(said) && !THINKING.test(said) && said.split(/\s+/).length <= CLUE_WORDS
      return game?.stage === 'vote' && /^\d{1,2}$/.test(said) && Boolean(game.players[said - 1]) && game.players.some(player => same(player.ids, ids))
    },
    /** Plays such a message, and returns the emoji to react with. */
    play(chat, ids, text) {
      if (!this.isInput(chat, ids, text)) return null
      const game = games.get(chat), player = game.players.find(player => same(player.ids, ids)), said = text.trim()
      if (game.stage === 'vote') {
        if (game.players[said - 1] === player) return '❌'
        cast(chat, game, player, said - 1)
        return '🗳️'
      }
      const clue = said.replace(/[*_~`]/g, '').replace(/\s+/g, ' ').slice(0, 60)
      if (simple(clue).includes(simple(player.word))) return '❌'
      if (game.players.some(({ clues }) => clues.some(each => simple(each) === simple(clue)))) return '🔁'
      player.clues.push(clue)
      next(chat, game)
      return '✅'
    },
    /** A vote in the poll. WhatsApp only sends the hashes of what someone has ticked now, and none when they took it back. */
    voted(chat, pollId, ids, hashes) {
      const game = games.get(chat), player = game?.players.find(player => same(player.ids, ids))
      if (game?.stage !== 'vote' || !game.pollId || pollId !== game.pollId || !player) return false
      cast(chat, game, player, game.options.findIndex(option => hashes.includes(hashOf(option))))
      return true
    }
  }
}
