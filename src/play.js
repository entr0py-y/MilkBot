import { randomInt } from 'node:crypto'
import { dayOf } from './activity.js'
import { pictured } from './board.js'
import { duration } from './afk.js'
import { kickoff, teamsNamed } from './football.js'
import { paysOf } from './matchbets.js'
import { CLOSEST_ROUNDS, inUnits } from './closest.js'
import { arrowSticker } from './arrow.js'
import { oneOf, tag } from './fun.js'
import { labelSticker } from './label.js'
import { personOf, prizesFor, ROUNDS } from './race.js'
import { GIVEN, LOST, STOLEN } from './money.js'
import { DUEL_MAX, DUEL_MIN } from './duel.js'
import { MOST_TICKETS, potShare, TICKET } from './lottery.js'
import { MATH_ROUNDS } from './math.js'
import { SCRAMBLE_ROUNDS } from './scramble.js'
import { LEAST } from './imposter.js'
import { ROULETTE_MAX, ROULETTE_MIN } from './roulette.js'
import { CRASH_MAX, CRASH_MIN } from './crash.js'
import { HORSE_MAX, HORSE_MIN } from './horse.js'
import { FINE, FINE_MAX, FINE_MIN } from './taboo.js'
import { BOUNTY_MIN } from './bounty.js'
import { BOOST_MOST, CROWBAR_CHANCE, CROWBAR_MOST, leftOf, ROB_CHANCE, ROB_MOST, spend } from './powers.js'
import { createLoans, INTEREST, LOAN_MIN } from './loan.js'
import { LEAST as LEAST_DRAWING } from './sketch.js'
import { LEAST as LEAST_SURVIVING } from './survive.js'
import { MOST } from './tomato.js'
import { LINES } from './voice.js'
import { betMost } from './xp.js'

const DAY_MS = 24 * 60 * 60_000
const DAILY = 1000
const STREAK_BONUS = 200
const MAX_STREAK = 7
const ROB_EVERY = 60 * 60_000
const ROB_MIN = 500
/** How often one person can be robbed in a day, by everyone together. Robberies that fail cost them nothing, so those don't count. */
const ROBBED_MOST = 2
/** How many tomatoes /shame throws. */
const SHAMED_WITH = 5
const BET_MAX = 5000
const BET_EVERY = 10_000
/** /beg is for people who are broke: under this many coins, once a day. */
const BEG = 250
/** How many matches /match lists when no team is named. */
const MATCHES_LISTED = 6
const LISTED = 5
const PER_LETTER = 80
export const ZOOM_ROUNDS = 10
const WORD_BONUS = 450
export const FLAG_PRIZE = 230
export { personOf }

/** What each game in a group is called behind the slash, and which part of the bot runs it. */
/** What each game is called on a leaderboard. */
export const GAME_TITLES = { flag: 'flag race', whosthat: 'pokeguess', zoom: 'zoom', closest: 'closest', math: 'math race', scramble: 'scramble', hangman: 'hangman', bomb: 'bomb', imposter: 'imposter', ttt: 'tic tac toe', penalty: 'penalties', horse: 'horse race', roulette: 'roulette', crash: 'crash', draw: 'draw', survive: 'survive', poke: 'poke battles' }
const GAMES = { hangman: 'hangman', flag: 'flags', whosthat: 'pokeGuess', wyr: 'wyr', bomb: 'bomb', closest: 'closest', zoom: 'pokeZoom', math: 'math', scramble: 'scramble', imposter: 'imposter', ttt: 'ttt', penalty: 'penalty', horse: 'horse', roulette: 'roulette', crash: 'crash', draw: 'sketch', survive: 'survive' }
/** The game that's running in a group, or nothing. There's only ever one, so nobody has to guess what an answer is for. */
export const runningGame = (parts, chatId, except) => Object.keys(GAMES).find(name => name !== except && (name === 'hangman' ? parts.hangman?.board(chatId) : parts[GAMES[name]]?.isOn(chatId)))
export const stopGame = (parts, chatId, name = runningGame(parts, chatId)) => { if (name) parts[GAMES[name]].stop(chatId) }

/** Games and play money. `random(n)` gives a whole number below n. None of these use the AI. */
export function playCommands({ request, args, chatId, send, say, chat, activity, coins, hangman, flags, wyr, bomb, pokeGuess, pokeZoom, closest, math, scramble = null, stones, lottery = null, duels = null, matchBets = null, imposter = null, ttt = null, penalty = null, horse = null, roulette = null, crash = null, taboo = null, bounties = null, sketch = null, survive = null, poke = null, mark = () => {}, random = randomInt, now = Date.now }) {
  /** The most this person may put on a game that takes up to `top`. */
  const most = (ids, top) => Math.min(top, betMost({ stones, poke }, ids))
  const { sender, targets = [], isOwner } = request, isStop = /^(?:stop|end|quit|cancel)$/i.test(args)
  /** Coin commands are about people in a group, so each gets the group's members first. */
  const inGroup = play => async () => {
    if (!chat.isGroup) return say(LINES.groupsOnly)
    const group = await chat.group()
    const idsOf = id => group.people.find(ids => ids.includes(id))
    return play({ group, idsOf, me: idsOf(sender[0]) ?? sender })
  }
  /** Who is tagged or replied to, or null. */
  const target = idsOf => {
    const { quotedKey, quotedAuthor = [] } = request, id = targets[0] ?? (quotedKey && !quotedKey.fromMe ? quotedAuthor[0] : null)
    return id ? { id, them: idsOf(id) } : null
  }
  /** What the tomatoes need to know about whoever gets them. */
  const tomatoes = ({ id, them }, count) => ({ kind: 'tomato', ids: [id], names: [activity.nameOf(chatId, them) || (them.some(one => sender.includes(one)) ? who : '') || 'someone'], seed: them.join(), count })
  /** For games that start with a private message. The bot can't send one to itself. */
  const inPrivate = play => inGroup(({ group, idsOf }) => {
    const me = idsOf(sender[0])
    return me || isStop ? play({ group, me }) : say(LINES.ownNumber)
  })
  const parts = { hangman, flags, pokeGuess, pokeZoom, closest, math, scramble, wyr, bomb, imposter, ttt, penalty, horse, roulette, crash, sketch, survive }, otherGame = name => runningGame(parts, chatId, name)
  const mayStop = async isTheirs => isTheirs || isOwner || (await chat.group()).isAdmin(sender)
  /** Ends whatever game is running. */
  async function cancel() {
    if (!chat.isGroup) return say(LINES.groupsOnly)
    const name = otherGame()
    if (!name) return say(LINES.cancelNone)
    const game = parts[GAMES[name]]
    // Whoever is about to lose would like their coins back.
    if (['roulette', 'crash', 'horse'].includes(name) && !game.isLobby(chatId) && !isOwner) return say(LINES[`${name}NoStop`])
    if (!await mayStop((game.isStarter ?? game.isActor)(chatId, sender))) return say(LINES.hangNotYours)
    stopGame(parts, chatId, name)
    await say(LINES.cancelled(name))
  }
  /** A lobby, many questions, and coins for the best. `lines` and `win` are the ones of that game. */
  const race = async ({ game, name, lines, win, question, hint = ({ hint }, number, total) => ({ text: LINES.raceHint(hint, number, total) }), rounds = ROUNDS }) => {
    if (!chat.isGroup) return say(LINES.groupsOnly)
    if (isStop) {
      if (!game.isOn(chatId)) return say(lines.none)
      if (!await mayStop(game.isStarter(chatId, sender))) return say(LINES.hangNotYours)
      game.stop(chatId)
      return say(lines.stopped)
    }
    if (game.isOn(chatId)) return say(lines.on)
    const other = otherGame(name)
    if (other) return say(LINES.finishFirst(other))
    // In one line with everyone's answers, so a slow picture can't end up behind the next question.
    const post = chat.inGame ?? (content => send(content, { quote: false }))
    // The lobby and who's in it so far. The prizes grow as people join.
    const lobby = players => LINES.raceIn(lines.lobby(rounds, prizesFor(players.length, rounds).prizes), players.map(({ name }) => name))
    await game.race.start(chatId, {
      starter: sender, name: who, rounds,
      on: {
        open: players => post({ text: lobby(players) }),
        joined: (players, key) => post({ text: lobby(players), edit: key }),
        empty: () => post({ text: lines.empty }),
        begin: players => post({ text: lines.begin(players.map(({ name }) => name), rounds) }),
        round: (asked, { number, total }) => post(question(asked, number, total)),
        hint: (asked, { number, total }, at) => post(hint(asked, number, total, at)),
        late: (asked, { number, total, results }) => post(lines.late(asked, number, total, results)),
        broken: () => post({ text: lines.broken }),
        async done(ranked) {
          const { prizes, tookPart } = prizesFor(ranked.length, rounds)
          const rows = ranked.map((player, at) => ({ ...player, paid: player.score ? coins.earn(chatId, player.ids, prizes[at] ?? tookPart, dayOf(now()), null, `${GAME_TITLES[name]} prize`).paid : 0 }))
          if (rows[0]?.score) mark(chatId, rows[0].ids, rows[0].name, win)
          rows.forEach((row, at) => mark(chatId, row.ids, row.name, `played:${name}`))
          if (rows[0]?.score) mark(chatId, rows[0].ids, rows[0].name, `won:${name}`)
          if (rows[0]?.score) bounties?.beat(chatId, GAME_TITLES[name], [rows[0]], rows.slice(1))
          const text = LINES.raceDone(lines.title, rows)
          if (!rows[0]?.score) return post({ text })
          return post(await pictured({ text }, chat.draw, {
            title: lines.title.replace(/\*/g, '').replace(/[,.]? OVER$/, ''), ids: rows[0].ids,
            rows: rows.map(({ name, score, paid }) => ({ name, value: score, note: paid ? `+${paid} coins` : score ? 'for fun' : '' }))
          }))
        }
      }
    })
  }
  /** Someone's name without the characters WhatsApp formats with. */
  const who = (request.name ?? '').replace(/[*_~`]/g, '').trim() || 'someone'
  /** "/ticket" buys one, "/ticket 3" three. */
  const buyTickets = (me, wanted) => {
    const text = String(wanted ?? '').trim(), count = text ? Number(/^\d{1,2}$/.exec(text)?.[0] ?? 0) : 1
    if (!count) return say(LINES.ticketHow(MOST_TICKETS))
    const result = lottery.buy(chatId, me, who, count)
    if (result.error === 'max') return say(LINES.ticketMax(MOST_TICKETS, result.left))
    if (result.error === 'poor') return say(LINES.ticketPoor(TICKET, balance(me)))
    return say(LINES.ticketBought({ ...result, most: MOST_TICKETS }))
  }
  const nameOf = ids => activity.nameOf(chatId, ids) || tag(ids[0])
  const balance = ids => coins.balance(chatId, ids)
  const loans = createLoans({ coins, now })
  /** A sheet about one person: whoever is tagged or replied to, and otherwise the one asking. */
  const sheet = (title, rowsOf) => inGroup(async ({ idsOf, me }) => {
    const { quotedKey, quotedAuthor = [] } = request
    const asked = targets[0] ?? (quotedKey && !quotedKey.fromMe ? quotedAuthor[0] : null)
    const them = asked ? idsOf(asked) : me
    if (!them) return say(LINES.coinsNobody)
    const person = activity.nameOf(chatId, them) || (them.some(id => sender.includes(id)) ? who : '') || 'someone'
    const rows = rowsOf(stones?.countsOf?.(them) ?? {})
    if (!rows.length) return say(LINES.sheetEmpty(person))
    await send(await pictured({ text: [`*${title.toUpperCase()}*: ${person}`, ...rows.map(({ label, value }) => `${label}: *${value}*`)].join('\n') }, chat.draw,
      { kind: 'sheet', ids: [asked ?? sender[0]], names: [person], title, rows }))
  })

  return {
    wyr: inPrivate(async ({ group, me }) => {
      if (isStop) {
        if (!wyr.isOn(chatId)) return say(LINES.wyrNone)
        if (!wyr.isStarter(chatId, sender) && !isOwner && !group.isAdmin(sender)) return say(LINES.hangNotYours)
        wyr.stop(chatId)
        return say(LINES.wyrStopped)
      }
      if (wyr.isOn(chatId)) return say(LINES.wyrOn)
      const other = otherGame('wyr')
      if (other) return say(LINES.finishFirst(other))
      if (!await chat.dm(me, LINES.wyrAsk(wyr.start(chatId, me, who)))) { wyr.stop(chatId); return say(LINES.dmFailed) }
      wyr.go(chatId)
      await say(LINES.wyrStart)
    }),

    imposter: inPrivate(async ({ group, me }) => {
      if (!imposter) return say(LINES.inDevelopment)
      const word = args.trim().toLowerCase(), isMine = imposter.isStarter(chatId, sender) || isOwner
      if (isStop) {
        if (!imposter.isOn(chatId)) return say(LINES.imposterNone)
        if (!isMine && !group.isAdmin(sender)) return say(LINES.hangNotYours)
        imposter.stop(chatId)
        return say(LINES.imposterStopped)
      }
      if (imposter.isOn(chatId)) {
        if (!imposter.isLobby(chatId)) return say(LINES.imposterOn)
        if (!/^(?:go|start)$/.test(word) || !isMine) return say(LINES.imposterJoin)
        return imposter.go(chatId) ? undefined : say(LINES.imposterFew(LEAST))
      }
      const other = otherGame('imposter')
      if (other) return say(LINES.finishFirst(other))
      imposter.open(chatId, me, who)
    }),

    ttt: inGroup(async ({ group, idsOf, me }) => {
      if (!ttt) return say(LINES.inDevelopment)
      const word = args.trim().toLowerCase()
      if (isStop) {
        if (!ttt.isOn(chatId)) return say(LINES.tttNone)
        if (!ttt.isStarter(chatId, me) && !isOwner && !group.isAdmin(sender)) return say(LINES.hangNotYours)
        ttt.stop(chatId)
        return say(LINES.tttStopped)
      }
      if (/^(?:yes|y|accept|ok|okay|haan|ha)$/.test(word)) return ttt.accept(chatId, me, who) ? undefined : say(LINES.tttNotAsked)
      if (/^(?:no|n|nah|nope|decline|nahi)$/.test(word)) return say(ttt.refuse(chatId, me) ? LINES.tttRefused : LINES.tttNotAsked)
      if (ttt.isOn(chatId)) return say(LINES.tttOn)
      const other = otherGame('ttt')
      if (other) return say(LINES.finishFirst(other))
      if (!targets.length && request.tagsMe) return say(LINES.tttMe)
      const them = targets.length ? idsOf(targets[0]) : null
      if (targets.length && !them) return say(LINES.coinsNobody)
      if (them?.some(id => me.includes(id))) return say(LINES.tttSelf)
      ttt.challenge(chatId, me, who, them)
    }),

    penalty: inPrivate(async ({ group, me }) => {
      if (!penalty) return say(LINES.inDevelopment)
      const word = args.trim().toLowerCase()
      if (isStop) {
        if (!penalty.isOn(chatId)) return say(LINES.penaltyNoGame)
        if (!penalty.isStarter(chatId, me) && !isOwner && !group.isAdmin(sender)) return say(LINES.hangNotYours)
        penalty.stop(chatId)
        return say(LINES.penaltyStopped)
      }
      if (/^(?:yes|y|accept|ok|okay|haan|ha)$/.test(word)) return penalty.accept(chatId, me, who) ? undefined : say(LINES.penaltyNotAsked)
      if (/^(?:no|n|nah|nope|decline|nahi)$/.test(word)) return say(penalty.refuse(chatId, me) ? LINES.penaltyRefused : LINES.penaltyNotAsked)
      if (penalty.isOn(chatId)) return say(LINES.penaltyOn)
      const other = otherGame('penalty')
      if (other) return say(LINES.finishFirst(other))
      if (!targets.length && request.tagsMe) return say(LINES.penaltyMe)
      const idsOf = id => group.people.find(ids => ids.includes(id))
      const them = targets.length ? idsOf(targets[0]) : null
      if (targets.length && !them) return say(LINES.coinsNobody)
      if (them?.some(id => me.includes(id))) return say(LINES.penaltySelf)
      penalty.challenge(chatId, me, who, them)
    }),

    /** Everyone pays what the first one named, and backs one of five. */
    horse: inGroup(async ({ me }) => {
      if (!horse) return say(LINES.inDevelopment)
      const words = String(args ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean)
      if (isStop) return horse.isOn(chatId) ? cancel() : say(LINES.horseNone)
      if (horse.isOn(chatId)) {
        if (!horse.isLobby(chatId)) return say(LINES.horseOn)
        if (/^(?:go|start)$/.test(words[0] ?? '')) return horse.isStarter(chatId, me) || isOwner ? horse.go(chatId) : say(LINES.horseNotYours)
        // "/horse 3" or "/horse 1000 3": the horse is the last number, and the bet is already set.
        const picked = words.length && /^[1-5]$/.test(words.at(-1)) ? Number(words.at(-1)) : null
        const stake = horse.stakeOf(chatId)
        if (!horse.isIn(chatId, me) && stake > most(me, HORSE_MAX)) return say(LINES.betMax(most(me, HORSE_MAX)))
        if (!horse.isIn(chatId, me) && balance(me) < stake) return say(LINES.horsePoor(who, balance(me), stake))
        if (horse.isIn(chatId, me) && !picked) return say(LINES.horseIn)
        return horse.join(chatId, me, who, picked)
      }
      const other = otherGame('horse')
      if (other) return say(LINES.finishFirst(other))
      const have = balance(me)
      if (!have) return say(LINES.broke)
      const [stated = '', number] = words
      const stake = stated === 'all' ? Math.min(have, most(me, HORSE_MAX)) : /^\d{1,9}$/.test(stated) ? Number(stated) : 0
      if (!stake) return say(LINES.horseHow)
      if (stake < HORSE_MIN || stake > most(me, HORSE_MAX)) return say(LINES.horseRange(HORSE_MIN, most(me, HORSE_MAX)))
      if (stake > have) return say(LINES.betTooMuch(have))
      horse.open(chatId, me, who, stake, /^[1-5]$/.test(number ?? '') ? Number(number) : null)
    }),

    roulette: inGroup(async ({ me }) => {
      if (!roulette) return say(LINES.inDevelopment)
      const words = String(args ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean)
      if (isStop) return roulette.isOn(chatId) ? cancel() : say(LINES.rouletteNone)
      if (roulette.isOn(chatId)) {
        if (!roulette.isLobby(chatId)) return say(LINES.rouletteOn)
        return /^(?:go|start)$/.test(words[0] ?? '') && (roulette.isStarter(chatId, me) || isOwner) ? roulette.go(chatId) : say(LINES.rouletteJoin)
      }
      const other = otherGame('roulette')
      if (other) return say(LINES.finishFirst(other))
      const have = balance(me), alone = words.some(word => /^(?:me|bot|solo|alone|you)$/.test(word)) || Boolean(request.tagsMe), stated = words.find(word => word === 'all' || /^\d{1,9}$/.test(word))
      if (!have) return say(LINES.broke)
      if (!stated) return say(LINES.rouletteHow)
      const stake = stated === 'all' ? Math.min(have, most(me, ROULETTE_MAX)) : Number(stated)
      if (stake < ROULETTE_MIN || stake > most(me, ROULETTE_MAX)) return say(LINES.rouletteRange(ROULETTE_MIN, most(me, ROULETTE_MAX)))
      if (stake > have) return say(LINES.betTooMuch(have))
      roulette.open(chatId, me, who, stake, { alone })
    }),

    draw: inGroup(async ({ me }) => {
      if (!sketch?.isReady()) return say(LINES.inDevelopment)
      if (isStop) return sketch.isOn(chatId) ? cancel() : say(LINES.sketchNone)
      if (sketch.isOn(chatId)) {
        if (!sketch.isLobby(chatId)) return say(LINES.sketchOn)
        if (!/^(?:go|start)$/i.test(args.trim()) || !(sketch.isStarter(chatId, me) || isOwner)) return say(LINES.sketchJoin)
        return sketch.go(chatId) ? undefined : say(LINES.sketchFew(LEAST_DRAWING))
      }
      const other = otherGame('draw')
      if (other) return say(LINES.finishFirst(other))
      sketch.open(chatId, me, who)
    }),

    survive: inPrivate(async ({ me }) => {
      if (!survive) return say(LINES.inDevelopment)
      if (isStop) return survive.isOn(chatId) ? cancel() : say(LINES.surviveNone)
      if (survive.isOn(chatId)) {
        if (!survive.isLobby(chatId)) return say(LINES.surviveOn)
        if (!/^(?:go|start)$/i.test(args.trim()) || !(survive.isStarter(chatId, me) || isOwner)) return say(LINES.surviveJoin)
        return survive.go(chatId) ? undefined : say(LINES.surviveFew(LEAST_SURVIVING))
      }
      const other = otherGame('survive')
      if (other) return say(LINES.finishFirst(other))
      survive.open(chatId, me, who)
    }),

    /** Everyone names their own bet. The first one opens the flight, and until it leaves the others get on the same way. */
    crash: inGroup(async ({ me }) => {
      if (!crash) return say(LINES.inDevelopment)
      const word = String(args ?? '').trim().toLowerCase(), isLobby = crash.isLobby(chatId)
      if (isStop) return crash.isOn(chatId) ? cancel() : say(LINES.crashNone)
      if (crash.isOn(chatId) && !isLobby) return say(LINES.crashOn)
      if (isLobby && /^(?:go|start)$/.test(word)) return crash.isStarter(chatId, me) || isOwner ? crash.go(chatId) : say(LINES.crashNotYours)
      if (isLobby && crash.isIn(chatId, me)) return say(LINES.crashIn)
      const other = otherGame('crash')
      if (other) return say(LINES.finishFirst(other))
      const have = balance(me)
      if (!have) return say(LINES.broke)
      const stake = word === 'all' ? Math.min(have, most(me, CRASH_MAX)) : /^\d{1,9}$/.test(word) ? Number(word) : 0
      if (!stake) return say(LINES.crashHow)
      if (stake < CRASH_MIN || stake > most(me, CRASH_MAX)) return say(LINES.crashRange(CRASH_MIN, most(me, CRASH_MAX)))
      if (stake > have) return say(LINES.betTooMuch(have))
      crash[isLobby ? 'join' : 'open'](chatId, me, who, stake)
    }),

    /** Isn't one of the games that take turns: it goes on for an hour, whatever else is played. */
    taboo: inGroup(async ({ me }) => {
      if (!taboo) return say(LINES.inDevelopment)
      const running = taboo.status(chatId), word = String(args ?? '').trim()
      if (isStop) {
        if (!running) return say(LINES.tabooNone)
        if (!await mayStop(taboo.isStarter(chatId, me))) return say(LINES.hangNotYours)
        return say(LINES.tabooStopped(taboo.stop(chatId)))
      }
      if (running) return say(LINES.tabooOn(running))
      const fine = /^\d{1,9}$/.test(word) ? Number(word) : word ? 0 : FINE
      if (fine < FINE_MIN || fine > FINE_MAX) return say(LINES.tabooHow(FINE_MIN, FINE_MAX))
      await say(LINES.tabooStart(taboo.start(chatId, me, fine)))
    }),

    rules: () => say(LINES.rules),

    async hangman() {
      if (!chat.isGroup) return say(LINES.groupsOnly)
      const board = hangman.board(chatId)
      if (isStop) {
        if (!board) return say(LINES.hangNone)
        if (!hangman.isStarter(chatId, sender) && !isOwner && !(await chat.group()).isAdmin(sender)) return say(LINES.hangNotYours)
        return say(LINES.hangStopped(hangman.stop(chatId)))
      }
      if (board) return say(`${LINES.hangOn}\n${board}`)
      const other = otherGame('hangman')
      if (other) return say(LINES.finishFirst(other))
      await say(`${LINES.hangStart}\n${hangman.start(chatId, sender)}`)
    },

    async flag() {
      const later = text => send({ text }, { quote: false }).catch(error => console.error('Could not finish a flag game:', error.message))
      if (!/^quick$/i.test(args)) return race({
        game: flags, name: 'flag', win: 'flagWins',
        lines: { ...LINES.flagRace, on: LINES.flagOn, none: LINES.flagNone, late: ({ names }, number, total) => ({ text: LINES.flagRace.late(names[0], number, total) }) },
        question: ({ flag }, number, total) => ({ text: LINES.flagRace.round(flag, number, total) })
      })
      if (!chat.isGroup) return say(LINES.groupsOnly)
      if (flags.isOn(chatId)) return say(LINES.flagOn)
      const other = otherGame('flag')
      if (other) return say(LINES.finishFirst(other))
      await say(LINES.flagStart(FLAG_PRIZE))
      // On its own, WhatsApp shows the flag big.
      await send({ text: flags.start(chatId, { starter: sender, hint: letters => later(LINES.flagHint(letters)), end: name => later(LINES.flagOver(name)) }) }, { quote: false })
    },

    whosthat: () => race({
      game: pokeGuess, name: 'whosthat', win: 'pokeGuessWins',
      lines: { ...LINES.pokeRace, late: ({ title, picture }, number, total) => ({ image: picture, caption: LINES.pokeRace.late(title, number, total) }) },
      question: ({ shape }, number, total) => ({ image: shape, caption: LINES.pokeRace.round(number, total) })
    }),

    zoom: () => race({
      game: pokeZoom, name: 'zoom', win: 'zoomWins', rounds: ZOOM_ROUNDS,
      lines: { ...LINES.pokeRace, ...LINES.zoomRace, late: ({ title, picture }, number, total) => ({ image: picture, caption: LINES.pokeRace.late(title, number, total) }) },
      question: ({ shots }, number, total) => ({ image: shots[0], caption: LINES.zoomRace.round(number, total) }),
      hint: ({ shots }, number, total, at) => ({ image: shots[at + 1], caption: LINES.zoomRace.wider(number, total, at) })
    }),

    closest: () => race({
      game: closest, name: 'closest', win: 'closestWins', rounds: CLOSEST_ROUNDS,
      lines: { ...LINES.closestRace, late: (asked, number, total, results) => ({ text: LINES.closestRace.late({ ...asked, said: inUnits(asked.answer, asked) }, results.map(result => ({ ...result, said: inUnits(result.value, asked, false) })), number, total) }) },
      question: ({ question }, number, total) => ({ text: LINES.closestRace.round(question, number, total) })
    }),

    math: () => race({
      game: math, name: 'math', win: 'mathWins', rounds: MATH_ROUNDS,
      lines: { ...LINES.mathRace, late: ({ question, answer }, number, total) => ({ text: LINES.mathRace.late(question, answer, number, total) }) },
      question: ({ question }, number, total) => ({ text: LINES.mathRace.round(question, number, total) })
    }),

    scramble: () => race({
      game: scramble, name: 'scramble', win: 'scrambleWins', rounds: SCRAMBLE_ROUNDS,
      lines: { ...LINES.scrambleRace, late: ({ word }, number, total) => ({ text: LINES.scrambleRace.late(word, number, total) }) },
      question: ({ letters, topic }, number, total) => ({ text: LINES.scrambleRace.round(letters, topic, number, total) })
    }),

    cancel,

    wins: inGroup(async ({ group }) => {
      const board = stones?.winsRanking?.(group.people, 10) ?? []
      if (!board.length) return say(LINES.winsEmpty)
      const mentions = []
      const show = ({ ids, name }) => name || (mentions.push(ids[0]), tag(ids[0]))
      const rows = board.map((entry, idx) => {
        const medal = ['🥇', '🥈', '🥉'][idx] ?? `${idx + 1}.`
        const parts = Object.entries(entry.games).map(([g, n]) => `${g} ${n}`).join(', ')
        return `${medal} ${show(entry)} — *${entry.total}* win${entry.total === 1 ? '' : 's'}\n   _${parts}_`
      })
      await send(await pictured({ text: [LINES.winsTitle, ...rows].join('\n'), mentions }, chat.draw, {
        title: 'all game winners', ids: board[0].ids,
        rows: board.map(({ name, ids, total }) => ({ name: name || nameOf(ids), value: total, note: total === 1 ? 'win' : 'wins' }))
      }))
    }),

    coins: inGroup(async ({ idsOf, me }) => {
      if (!targets.length) {
        const loan = loans.of(me)
        return say(LINES.coinsYours(balance(me)) + (loan ? `\n${LINES.coinsOwed({ ...loan, when: kickoff(loan.due) })}` : ''))
      }
      const person = idsOf(targets[0])
      if (!person) return say(LINES.coinsNobody)
      await say(LINES.coinsTheirs(nameOf(person).replace(/^@.*/, 'they'), balance(person)))
    }),

    daily: inGroup(async ({ me }) => {
      const today = dayOf(now())
      const last = coins.get(chatId, me, 'daily')
      // A day that was given back counts once for the streak.
      const isAgain = last === today && coins.get(chatId, me, 'again') === today
      if (last === today && !isAgain) return say(LINES.dailyDone)
      const streak = isAgain ? coins.get(chatId, me, 'streak') ?? 1 : last === dayOf(now() - DAY_MS) ? (coins.get(chatId, me, 'streak') ?? 1) + 1 : 1
      const amount = DAILY + (Math.min(streak, MAX_STREAK) - 1) * STREAK_BONUS
      coins.set(chatId, me, { daily: today, streak, again: undefined })
      const total = coins.add(chatId, me, amount, 'daily'), taken = loans.garnish(me, amount)
      await say(LINES.daily(amount, streak, taken?.balance ?? total) + (taken ? `\n${LINES.loanGarnish(taken)}` : ''))
    }),

    bet: inGroup(async ({ me }) => {
      const have = balance(me)
      if (!have) return say(LINES.broke)
      const wait = (coins.get(chatId, me, 'betAt') ?? 0) + BET_EVERY - now()
      if (wait > 0) return say(LINES.betWait(Math.ceil(wait / 1000)))
      // "/bet 500 up", "/bet down all" or "/bet u 500": an amount and a way, either way round.
      const words = String(args ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean)
      const sideOf = word => /^(?:u|up|⬆️?|↑)$/u.test(word) ? 'up' : /^(?:d|down|⬇️?|↓)$/u.test(word) ? 'down' : null
      const side = words.map(sideOf).find(Boolean), rest = words.filter(word => !sideOf(word))
      const amount = rest.length !== 1 ? 0 : rest[0] === 'all' ? Math.min(have, most(me, BET_MAX)) : /^\d{1,9}$/.test(rest[0]) ? Number(rest[0]) : 0
      if (!amount) return say(LINES.betHow)
      if (!side) return say(LINES.betSide(rest[0]))
      if (amount > have) return say(LINES.betTooMuch(have))
      if (amount > most(me, BET_MAX)) return say(LINES.betMax(most(me, BET_MAX)))
      coins.set(chatId, me, { betAt: now() })
      // Slightly under half, or everyone would be rich by Friday.
      const won = random(100) < 48
      const landed = won ? side : side === 'up' ? 'down' : 'up'
      // A charm or insurance from the shop is only used up when there is something to add.
      const extra = Math.min(Math.floor(amount / 2), BOOST_MOST), power = won ? 'charm' : 'insurance'
      const boost = extra && leftOf(coins, chatId, me, power, now()) ? extra : 0
      const uses = boost ? spend(coins, chatId, me, power) : 0
      const total = coins.add(chatId, me, (won ? amount : -amount) + boost, `bet ${won ? 'won' : 'lost'}`)
      if (won && amount === BET_MAX) mark(chatId, me, request.name, 'highRoll')
      if (!total) mark(chatId, me, request.name, 'broke')
      mark(chatId, me, request.name, won ? 'betsWon' : 'betsLost')
      if (!won) mark(chatId, me, request.name, LOST, amount - boost)
      // The arrow comes first, then the verdict. The coins are already counted, so a sticker that fails changes nothing.
      const sticker = await arrowSticker(landed).catch(error => { console.error('Could not draw the arrow:', error.message); return null })
      // Some of a lost bet goes into the group's lottery, so it comes back to someone. The rest is gone for good.
      const toPot = !won && lottery ? potShare(amount - boost) : 0
      lottery?.feed(chatId, toPot)
      if (sticker) await send({ sticker })
      await say(LINES.betResult(landed, oneOf(won ? LINES.betWon : LINES.betLost)(amount, total)) + (boost ? `\n${LINES[won ? 'betCharm' : 'betInsured'](boost, uses)}` : '') + (toPot ? `\n${LINES.betToPot(toPot)}` : ''))
    }),

    /** Bets on real football matches: "/match" lists them, "/match arsenal 500" or "/match arsenal draw 500" bets. */
    match: inGroup(async ({ me }) => {
      if (!matchBets) return say(LINES.inDevelopment)
      const words = String(args ?? '').toLowerCase().split(/\s+/).filter(Boolean)
      // The amount is last, or first. A team like "schalke 04" keeps its number.
      const isAmount = word => word === 'all' || /^[1-9]\d{0,8}$/.test(word)
      const stakeAt = words.length && isAmount(words.at(-1)) ? words.length - 1 : words.length && isAmount(words[0]) ? 0 : -1
      const stated = words[stakeAt], rest = words.filter((_, at) => at !== stakeAt)
      const onDraw = rest.includes('draw'), asked = rest.filter(word => !['draw', 'on', 'win', 'vs', 'v'].includes(word)).join(' ').slice(0, 40)
      let matches
      try {
        matches = await matchBets.matches()
      } catch (error) {
        console.error('Matches to bet on:', error.message)
        return say(LINES.scoreDown)
      }
      if (!asked) {
        if (stated || onDraw) return say(LINES.matchHow)
        return say(LINES.matchList({ mine: matchBets.of(me).map(bet => ({ ...bet, pays: paysOf(bet.stake, bet.odds) })), matches: matches.slice(0, MATCHES_LISTED).map(match => ({ ...match, when: kickoff(match.at) })), most: BET_MAX }))
      }
      const teams = teamsNamed(matches, asked)
      if (!teams.length) return say(LINES.matchNone(asked.replace(/[*_~`]/g, '')))
      if (teams.length > 1) return say(LINES.matchWhich(teams.slice(0, 4).map(({ team }) => team.name)))
      const [{ team, side, match }] = teams
      if (!stated) return say(LINES.matchOne({ ...match, when: kickoff(match.at) }, team.name.toLowerCase()))
      const have = balance(me)
      if (!have) return say(LINES.broke)
      const stake = stated === 'all' ? Math.min(have, most(me, BET_MAX)) : Number(stated)
      if (stake > have) return say(LINES.betTooMuch(have))
      if (stake > most(me, BET_MAX)) return say(LINES.betMax(most(me, BET_MAX)))
      const placed = matchBets.place(chatId, me, request.name, match, onDraw ? 'draw' : side, stake)
      if (placed.error === 'closed') return say(LINES.matchClosed)
      if (placed.error === 'had') return say(LINES.matchHad(placed.bet))
      if (placed.error) return say(LINES.betTooMuch(balance(me)))
      await say(LINES.matchPlaced({ ...placed.bet, pays: paysOf(stake, placed.bet.odds), when: kickoff(match.at), balance: placed.balance }))
    }),

    /** Coins from the bank: "/loan 1000" borrows, "/loan pay" pays it back, or a part of it with a number. */
    loan: inGroup(async ({ me }) => {
      if (/@/.test(args)) return say(LINES.loanFriend)
      const loan = loans.of(me), limit = loans.limitOf(me)
      const [, paying, stated] = /^(pay|repay|return|back)?\s*(?:back\s*)?(\d{1,6}|all|max)?$/i.exec(String(args ?? '').trim().replace(/\s+/g, ' ')) ?? [null, null, 'odd']
      if (stated === 'odd') return say(LINES.loanHow)
      if (paying) {
        if (!loan) return say(LINES.loanNone)
        const have = balance(me), amount = /^\d/.test(stated ?? '') ? Math.min(Number(stated), loan.owes) : loan.owes
        if (!amount) return say(LINES.loanHow)
        if (amount > have) return say(LINES.loanPayPoor(loan.owes, have))
        return say(LINES.loanPaid(loans.pay(me, amount)))
      }
      if (loan) return say(LINES.loanOpen({ ...loan, when: kickoff(loan.due) }))
      if (!stated) return say(LINES.loanShow({ limit, min: LOAN_MIN, interest: INTEREST }))
      const amount = /^\d/.test(stated) ? Number(stated) : limit
      if (amount < LOAN_MIN) return say(LINES.loanMin(LOAN_MIN))
      const got = loans.take(chatId, me, amount)
      if (got.error === 'new') return say(LINES.loanNew(duration(Math.ceil(got.wait / 60_000) * 60)))
      if (got.error === 'limit') return say(LINES.loanLimit(got.limit))
      if (got.error) return say(LINES.loanToday)
      await say(LINES.loanGot({ amount, ...got, when: kickoff(got.due) }))
    }),

    beg: inGroup(async ({ me }) => {
      const have = balance(me), today = dayOf(now())
      if (have >= BEG) return say(LINES.begRich(have))
      if (coins.get(chatId, me, 'begDay') === today) return say(LINES.begDone)
      coins.set(chatId, me, { begDay: today })
      await say(oneOf(LINES.begGot)(BEG, coins.add(chatId, me, BEG, 'beg')))
    }),

    duel: inGroup(async ({ idsOf, me }) => {
      if (!duels) return say(LINES.inDevelopment)
      const word = String(args ?? '').trim().toLowerCase()
      if (/^(?:yes|y|accept|ok|okay|haan|ha)$/.test(word)) {
        const duel = duels.answer(chatId, me)
        if (!duel) return say(LINES.duelNone)
        const { from, amount } = duel
        // Both may have spent their coins since.
        if (balance(from) < amount) return say(LINES.duelGone(duel.fromName))
        if (balance(me) < amount) return say(LINES.betTooMuch(balance(me)))
        if (amount > most(me, DUEL_MAX)) return say(LINES.betMax(most(me, DUEL_MAX)))
        let mine, theirs
        do { theirs = random(6) + 1; mine = random(6) + 1 } while (mine === theirs)
        const [winner, loser] = theirs > mine ? [from, me] : [me, from]
        // Each side's /log names the other one.
        coins.add(chatId, loser, -amount, `duel lost to ${winner === me ? request.name : duel.fromName}`)
        coins.add(chatId, winner, amount, `duel won vs ${winner === me ? duel.fromName : request.name}`)
        mark(chatId, winner, winner === me ? request.name : duel.fromName, 'duelsWon')
        mark(chatId, loser, loser === me ? request.name : duel.fromName, LOST, amount)
        bounties?.beat(chatId, 'a duel', [{ ids: winner }], [{ ids: loser }])
        return send({ text: LINES.duelResult({ them: tag(from[0]), theirs, me: tag(me[0]), mine, winner: tag(winner[0]), amount, theirTotal: balance(from), myTotal: balance(me) }), mentions: [from[0], me[0]] })
      }
      if (/^(?:no|n|nah|nope|decline|nahi)$/.test(word)) {
        const duel = duels.answer(chatId, me)
        return duel ? send({ text: LINES.duelNo(tag(duel.from[0])), mentions: [duel.from[0]] }) : say(LINES.duelNone)
      }
      if (/^(?:cancel|stop|back|withdraw)$/.test(word)) return say(duels.withdraw(chatId, me) ? LINES.duelWithdrawn : LINES.duelNoneOut)
      const amount = Number(/(?:^|\s)(\d{1,6})(?:\s|$)/.exec(word)?.[1] ?? 0)
      if (!targets.length || !amount) return say(LINES.duelHow)
      const them = idsOf(targets[0])
      if (!them) return say(LINES.coinsNobody)
      if (them.some(id => me.includes(id))) return say(LINES.duelSelf)
      if (amount < DUEL_MIN || amount > most(me, DUEL_MAX)) return say(LINES.duelRange(DUEL_MIN, most(me, DUEL_MAX)))
      if (balance(me) < amount) return say(LINES.betTooMuch(balance(me)))
      if (balance(them) < amount) return send({ text: LINES.duelTheyPoor(tag(them[0]), balance(them)), mentions: [them[0]] })
      const asked = duels.challenge(chatId, me, who, them, amount)
      if (asked === 'waiting') return say(LINES.duelWaiting)
      if (asked === 'busy') return say(LINES.duelBusy)
      await send({ text: LINES.duelAsked(tag(them[0]), who, amount), mentions: [them[0]] })
    }),

    /** Coins on someone's head, for whoever beats them. "/bounty" lists them, "/bounty @someone 1000" puts some there. */
    bounty: inGroup(async ({ idsOf, me }) => {
      if (!bounties) return say(LINES.inDevelopment)
      const amount = Number(/(?:^|\s)(\d{1,9})(?:\s|$)/.exec(args)?.[1] ?? 0)
      if (!targets.length) return say(request.tagsMe ? LINES.bountyMe : amount ? LINES.bountyHow : LINES.bountyBoard(bounties.board(chatId).slice(0, LISTED)))
      const them = idsOf(targets[0])
      if (!them) return say(LINES.coinsNobody)
      if (them.some(id => me.includes(id))) return say(LINES.bountySelf)
      if (!amount) return say(LINES.bountyHow)
      if (amount < BOUNTY_MIN) return say(LINES.bountyMin(BOUNTY_MIN))
      if (amount > balance(me)) return say(LINES.betTooMuch(balance(me)))
      // A friend could collect it, so whatever stops /give stops this too.
      const { wait, owes } = coins.handing(chatId, me)
      if (owes) return say(LINES.giveOwes(owes))
      if (wait) return say(LINES.giveNew(duration(Math.ceil(wait / 60_000) * 60)))
      coins.set(chatId, me, { givenOn: dayOf(now()) })
      const total = bounties.place(chatId, { by: me, byName: who, on: them, onName: (activity.nameOf(chatId, them) || 'someone').replace(/[*_~`]/g, ''), amount })
      await send({ text: LINES.bountyPlaced({ who: tag(them[0]), by: who, amount, total }), mentions: [them[0]] })
    }),

    /** Every coin change of your own, like a bank statement. It's sent to your own chat, so the numbers stay private. */
    log: async () => {
      const count = Math.min(Math.max(Number(args.match(/\d+/)?.[0]) || 15, 1), 40)
      const { balance, owes, entries } = coins.statement(chatId, sender, count)
      const when = at => new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })
      const text = LINES.statement({ rows: entries.map(({ at, amount, balance: after, why }) => ({ when: when(at), amount, after, why })), balance, owes, count })
      if (!chat.isGroup) return say(text)
      if (!await chat.dm(sender, text)) return say(LINES.dmFailed)
      await say(LINES.statementSent)
    },

    lottery: inGroup(async ({ me }) => {
      if (!lottery) return say(LINES.inDevelopment)
      const buying = /^(?:buy|ticket|tickets)\b/i.test(String(args ?? '').trim())
      if (buying) return buyTickets(me, String(args).replace(/^\S+\s*/, ''))
      await say(LINES.lotteryShow({ ...lottery.status(chatId, me), price: TICKET, most: MOST_TICKETS }))
    }),

    ticket: inGroup(async ({ me }) => {
      if (!lottery) return say(LINES.inDevelopment)
      return buyTickets(me, args)
    }),

    rob: inGroup(async ({ idsOf, me }) => {
      if (!targets.length) return say(LINES.robHow)
      const victim = idsOf(targets[0])
      if (!victim) return say(LINES.coinsNobody)
      if (victim.some(id => me.includes(id))) return say(LINES.robSelf)
      const wait = (coins.get(chatId, me, 'robbed') ?? 0) + ROB_EVERY - now()
      if (wait > 0) return say(LINES.robWait(duration(Math.ceil(wait / 60_000) * 60)))
      if (balance(me) < ROB_MIN) return say(LINES.robPoor(ROB_MIN))
      // Otherwise the starting coins of people who never play would be free money.
      if (!coins.hasPlayed(chatId, victim)) return say(LINES.robNew)
      if (balance(victim) < ROB_MIN) return say(LINES.robThem)
      // Only up, never down: someone with less than you isn't worth robbing.
      if (balance(victim) < balance(me)) return say(LINES.robPoorer)
      const today = dayOf(now()), robbedOn = coins.get(chatId, victim, 'robbedOn'), times = robbedOn?.day === today ? robbedOn.count : 0
      if (times >= ROBBED_MOST) return say(LINES.robEnough)
      const safe = (coins.get(chatId, victim, 'robbedAt') ?? 0) + ROB_EVERY - now()
      if (safe > 0) return say(LINES.robSafe(duration(Math.ceil(safe / 60_000) * 60)))
      const shield = leftOf(coins, chatId, victim, 'shield', now())
      if (shield) return say(LINES.robShield(duration(Math.ceil(shield / 60_000) * 60)))
      // Nobody robs from behind a shield.
      const dropped = leftOf(coins, chatId, me, 'shield', now()) > 0
      coins.set(chatId, me, { robbed: now(), ...(dropped && { shield: now() }) })
      const crowbar = leftOf(coins, chatId, me, 'crowbar', now()) > 0
      if (crowbar) spend(coins, chatId, me, 'crowbar')
      const worked = random(100) < (crowbar ? CROWBAR_CHANCE : ROB_CHANCE)
      const [from, to] = worked ? [victim, me] : [me, victim]
      // Nobody takes more than they have themselves, so robbing the richest means having something to lose.
      const amount = Math.min(Math.max(1, Math.floor(balance(from) * (10 + random(21)) / 100)), balance(me), crowbar ? CROWBAR_MOST : ROB_MOST)
      const masked = !worked && leftOf(coins, chatId, me, 'mask', now()) > 0
      if (masked) spend(coins, chatId, me, 'mask')
      const bitten = !worked && !masked && leftOf(coins, chatId, victim, 'dog', now()) > 0
      const moved = masked ? 0 : bitten ? Math.min(amount * 2, balance(me)) : amount
      if (worked) coins.set(chatId, victim, { robbedAt: now(), robbedOn: { day: today, count: times + 1 } })
      const victimName = activity?.nameOf?.(chatId, victim) || 'someone'
      coins.add(chatId, from, -moved, worked ? `robbed by ${request.name}` : `failed rob, paid ${victimName}`)
      coins.add(chatId, to, moved, worked ? `robbed ${victimName}` : `failed rob by ${request.name}`)
      if (worked) mark(chatId, me, request.name, 'robberies')
      if (worked) mark(chatId, me, request.name, STOLEN, moved)
      else mark(chatId, me, request.name, 'robFails')
      const text = masked ? LINES.robMasked(tag(victim[0])) : oneOf(worked ? LINES.robbed : LINES.robFailed)(tag(victim[0]), moved)
      await send({ text: text + (bitten ? `\n${LINES.robDog}` : '') + (dropped ? `\n${LINES.robDropped}` : ''), mentions: [victim[0]] })
    }),

    /** The owner hands out or takes away coins, as many as they like. Their own number only, like /vibecode. */
    async money() {
      if (!chat.isBoss) return say(LINES.ownerOnly)
      const typed = /(?:^|\s)([+-]?)(\d{1,15})(?=\s|$)/.exec(args.replace(/@\S+/g, ' ').replace(/(?<=\d),(?=\d)/g, ''))
      if (!typed || !Number(typed[2])) return say(LINES.moneyHow)
      // Whoever is tagged or replied to. Without anyone it's the owner's own wallet.
      const { quotedKey, quotedAuthor = [] } = request, id = targets[0] ?? (quotedKey && !quotedKey.fromMe ? quotedAuthor[0] : null)
      const them = !id ? sender : chat.isGroup ? (await chat.group()).people.find(ids => ids.includes(id)) : null
      if (!them) return say(LINES.coinsNobody)
      const takes = typed[1] === '-', before = coins.balance(chatId, them)
      const after = coins.add(chatId, them, takes ? -Number(typed[2]) : Number(typed[2]), takes ? 'taken by the boss' : 'from the boss')
      const who = tag(id ?? sender[0])
      await send({ text: LINES.moneyDone(who, after - before, after), mentions: [id ?? sender[0]] })
    },

    give: inGroup(async ({ idsOf, me }) => {
      const amount = Number(/(?:^|\s)(\d{1,9})(?:\s|$)/.exec(args)?.[1] ?? 0)
      if (!targets.length || !amount) return say(LINES.giveHow)
      const them = idsOf(targets[0])
      if (!them) return say(LINES.coinsNobody)
      if (them.some(id => me.includes(id))) return say(LINES.giveSelf)
      const { wait, owes } = coins.handing(chatId, me)
      if (owes) return say(LINES.giveOwes(owes))
      if (amount > balance(me)) return say(LINES.betTooMuch(balance(me)))
      if (wait) return say(LINES.giveNew(duration(Math.ceil(wait / 60_000) * 60)))
      const themName = activity?.nameOf?.(chatId, them) || 'someone'
      coins.pass(chatId, me, them, amount, dayOf(now()), { out: `gave to ${themName}`, in: `got from ${request.name}` })
      mark(chatId, me, request.name, GIVEN, amount)
      await send({ text: LINES.gave(tag(them[0]), amount), mentions: [them[0]] })
    }),

    stats: sheet('game stats', counts => {
      const games = Object.keys(counts).filter(key => key.startsWith('played:')).map(key => key.slice(7)).sort((a, b) => counts[`played:${b}`] - counts[`played:${a}`])
      const line = (played, won) => `${won} won, ${Math.max(0, played - won)} lost`
      const bets = (counts.betsWon ?? 0) + (counts.betsLost ?? 0), robs = (counts.robberies ?? 0) + (counts.robFails ?? 0)
      const rows = games.map(game => ({ label: game, value: line(counts[`played:${game}`], counts[`won:${game}`] ?? 0) }))
      // Bets and robberies stay in view, however many games there are.
      const money = [bets && { label: 'bets', value: line(bets, counts.betsWon ?? 0) }, robs && counts.robFails !== undefined && { label: 'robberies', value: line(robs, counts.robberies ?? 0) }].filter(Boolean)
      return [...rows.slice(0, 6 - money.length), ...money]
    }),

    shame: inGroup(async ({ idsOf, me }) => {
      if (!targets.length && request.tagsMe) return say(LINES.shameMe)
      const found = target(idsOf) ?? { id: sender[0], them: me }
      if (!found.them) return say(LINES.coinsNobody)
      await send(await pictured({ text: `🍅 ${oneOf(LINES.boos)(tag(found.id))}`, mentions: [found.id] }, chat.draw, { ...tomatoes(found, SHAMED_WITH), title: 'wall of shame' }))
    }),

    /** /tomato 5 @someone: a sticker of that many smashing on their photo. */
    tomato: inGroup(async ({ idsOf }) => {
      if (!targets.length && (request.tagsMe || request.quotedKey?.fromMe)) return say(LINES.shameMe)
      // The number of someone who is tagged isn't how many.
      const count = Math.min(MOST, Number(/(?:^|\s)(\d{1,9})(?=\s|$)/.exec(args.replace(/@\S+/g, ' '))?.[1] ?? 1)), found = target(idsOf)
      if (!found || !count) return say(LINES.tomatoHow)
      if (!found.them) return say(LINES.coinsNobody)
      const made = await Promise.resolve(chat.draw?.({ ...tomatoes(found, count), isSticker: true })).catch(error => { console.error('Could not draw the tomatoes:', error.message); return null })
      await send(made?.sticker ? { sticker: labelSticker(made.sticker) } : { text: `${'🍅'.repeat(count)} ${tag(found.id)}`, mentions: [found.id] })
    }),

    rich: inGroup(async ({ group }) => {
      const mentions = []
      const show = ids => activity.nameOf(chatId, ids) || (mentions.push(ids[0]), tag(ids[0]))
      const ranking = group.people.map(ids => ({ ids, has: balance(ids), played: coins.get(chatId, ids, 'ids') }))
        .filter(({ played }) => played).sort((a, b) => b.has - a.has).slice(0, LISTED)
      if (!ranking.length) return say(LINES.richEmpty)
      await send(await pictured({ text: [LINES.richTitle, ...ranking.map(({ ids, has }, index) => `${index + 1}. ${show(ids)} *${has}*`)].join('\n'), mentions }, chat.draw, {
        title: 'richest here', ids: ranking[0].ids,
        rows: ranking.map(({ ids, has }) => ({ name: activity.nameOf(chatId, ids), value: has, note: 'coins' }))
      }))
    })
  }
}

/** Plays a hangman guess and pays for it. Returns what to say, or nothing when the game is already over. */
export function playGuess({ hangman, coins, chatId, sender, name, text, mark = () => {}, now = Date.now }) {
  // Taken first: the word is gone once it's finished.
  const game = hangman.id(chatId)
  const { result, letter, word, found, board, drawing, seconds } = hangman.guess(chatId, personOf(sender), text) ?? {}
  if (!result) return ''
  const prize = result === 'right' ? found * PER_LETTER : result === 'won' ? found * PER_LETTER + WORD_BONUS : 0
  const who = name.replace(/[*_~]/g, '').trim() || 'someone'
  const earned = prize ? LINES.earned(who, coins.earn(chatId, sender, prize, dayOf(now()), game)) : ''
  if (result === 'won') mark(chatId, sender, who, 'words')
  return {
    wait: () => LINES.hangWait(who, seconds),
    repeat: () => LINES.hangRepeat(letter),
    right: () => `${LINES.hangRight(letter, earned)}\n${board}`,
    wrong: () => `${LINES.hangWrong(letter)}\n${board}`,
    lost: () => `${LINES.hangLost(word)}\n${drawing}`,
    won: () => LINES.hangWon(who, word, earned)
  }[result]()
}

/** Plays an answer to /flag. Returns what to say, which for a wrong one or a late one is nothing. */
export function playFlag({ flags, coins, chatId, sender, name, text, mark = () => {}, now = Date.now }) {
  const { country, out, number, total, score } = flags.guess(chatId, sender, text) ?? {}
  const who = name.replace(/[*_~]/g, '').trim() || 'someone'
  if (out) return LINES.flagOut(who)
  if (!country) return ''
  mark(chatId, sender, who, 'flags')
  // In a race the coins come at the end.
  return number ? LINES.flagRace.point(country, who, score, number, total) : LINES.flagWon(country, LINES.earned(who, coins.earn(chatId, sender, FLAG_PRIZE, dayOf(now()))))
}

/** Plays an answer to /pokeguess or /zoom. Returns what to send, or null when there is nothing to say. */
export function playPokeGuess({ pokeGuess, chatId, sender, name, text }) {
  const { question, out, number, total, score } = pokeGuess.guess(chatId, sender, text) ?? {}, who = name.replace(/[*_~]/g, '').trim() || 'someone'
  if (out) return { text: LINES.pokeRace.out(who) }
  return question ? { image: question.picture, caption: LINES.pokeRace.point(question.title, who, score, number, total) } : null
}

/** Plays an answer to /scramble. Returns what to say, or nothing. */
export function playScramble({ scramble, chatId, sender, name, text }) {
  const { question, out, number, total, score } = scramble.guess(chatId, sender, text) ?? {}, who = name.replace(/[*_~]/g, '').trim() || 'someone'
  if (out) return LINES.scrambleRace.out(who)
  return question ? LINES.scrambleRace.point(question.word, who, score, number, total) : ''
}
/** Plays an answer to /math. Returns what to say, or nothing. */
export function playMath({ math, chatId, sender, name, text }) {
  const { question, out, number, total, score } = math.guess(chatId, sender, text) ?? {}, who = name.replace(/[*_~]/g, '').trim() || 'someone'
  if (out) return LINES.mathRace.out(who)
  return question ? LINES.mathRace.point(question.answer, who, score, number, total) : ''
}
