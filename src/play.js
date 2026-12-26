import { randomInt } from 'node:crypto'
import { dayOf } from './activity.js'
import { duration } from './afk.js'
import { DILEMMAS } from './content.js'
import { oneOf, tag } from './fun.js'
import { LINES } from './voice.js'

const DAY_MS = 24 * 60 * 60_000
const DAILY = 100
const STREAK_BONUS = 20
const MAX_STREAK = 7
const ROB_EVERY = 60 * 60_000
const ROB_MIN = 50
const LISTED = 5
const PER_LETTER = 10
const WORD_BONUS = 50
export const FLAG_PRIZE = 30

/** Games and play money. `random(n)` gives a whole number below n. None of these use the AI. */
export function playCommands({ request, args, chatId, send, say, chat, activity, coins, hangman, flags, sendPoll, asked, random = randomInt, now = Date.now }) {
  const { sender, targets = [], isOwner } = request
  /** Coin commands are about people in a group, so each gets the group's members first. */
  const inGroup = act => async () => {
    if (!chat.isGroup) return say(LINES.groupsOnly)
    const group = await chat.group()
    const idsOf = id => group.people.find(ids => ids.includes(id))
    return act({ group, idsOf, me: idsOf(sender[0]) ?? sender })
  }
  const nameOf = ids => activity.nameOf(chatId, ids) || tag(ids[0])
  const balance = ids => coins.balance(chatId, ids)

  return {
    async wyr() {
      const recent = asked.get(chatId) ?? []
      const [index, options] = oneOf([...DILEMMAS.entries()].filter(([index]) => !recent.includes(index)))
      asked.set(chatId, [...recent, index].slice(-Math.floor(DILEMMAS.length * 0.7)))
      await sendPoll({ question: LINES.wyr, options })
    },

    async hangman() {
      if (!chat.isGroup) return say(LINES.groupsOnly)
      const board = hangman.board(chatId)
      if (/^(?:stop|end|quit)$/i.test(args)) {
        if (!board) return say(LINES.hangNone)
        if (!hangman.isStarter(chatId, sender) && !isOwner && !(await chat.group()).isAdmin(sender)) return say(LINES.hangNotYours)
        return say(LINES.hangStopped(hangman.stop(chatId)))
      }
      if (board) return say(`${LINES.hangOn}\n${board}`)
      await say(`${LINES.hangStart}\n${hangman.start(chatId, sender)}`)
    },

    async flag() {
      if (!chat.isGroup) return say(LINES.groupsOnly)
      if (flags.isOn(chatId)) return say(LINES.flagOn)
      const later = text => send({ text }, { quote: false }).catch(error => console.error('Could not finish a flag game:', error.message))
      await say(LINES.flagStart(FLAG_PRIZE))
      // On its own, WhatsApp shows the flag big.
      await send({ text: flags.start(chatId, { hint: letters => later(LINES.flagHint(letters)), end: name => later(LINES.flagOver(name)) }) }, { quote: false })
    },

    coins: inGroup(async ({ idsOf, me }) => {
      if (!targets.length) return say(LINES.coinsYours(balance(me)))
      const person = idsOf(targets[0])
      if (!person) return say(LINES.coinsNobody)
      await say(LINES.coinsTheirs(nameOf(person).replace(/^@.*/, 'they'), balance(person)))
    }),

    daily: inGroup(async ({ me }) => {
      const today = dayOf(now())
      const last = coins.get(chatId, me, 'daily')
      if (last === today) return say(LINES.dailyDone)
      const streak = last === dayOf(now() - DAY_MS) ? (coins.get(chatId, me, 'streak') ?? 1) + 1 : 1
      const amount = DAILY + (Math.min(streak, MAX_STREAK) - 1) * STREAK_BONUS
      coins.set(chatId, me, { daily: today, streak })
      await say(LINES.daily(amount, streak, coins.add(chatId, me, amount)))
    }),

    bet: inGroup(async ({ me }) => {
      const have = balance(me)
      if (!have) return say(LINES.broke)
      const amount = /^all$/i.test(args) ? have : /^\d{1,9}$/.test(args) ? Number(args) : 0
      if (!amount) return say(LINES.betHow)
      if (amount > have) return say(LINES.betTooMuch(have))
      // Slightly under half, or everyone would be rich by Friday.
      const won = random(100) < 48
      const total = coins.add(chatId, me, won ? amount : -amount)
      await say(oneOf(won ? LINES.betWon : LINES.betLost)(amount, total))
    }),

    rob: inGroup(async ({ idsOf, me }) => {
      if (!targets.length) return say(LINES.robHow)
      const victim = idsOf(targets[0])
      if (!victim) return say(LINES.coinsNobody)
      if (victim.some(id => me.includes(id))) return say(LINES.robSelf)
      const wait = (coins.get(chatId, me, 'robbed') ?? 0) + ROB_EVERY - now()
      if (wait > 0) return say(LINES.robWait(duration(Math.ceil(wait / 60_000) * 60)))
      if (balance(me) < ROB_MIN) return say(LINES.robPoor(ROB_MIN))
      if (balance(victim) < ROB_MIN) return say(LINES.robThem)
      coins.set(chatId, me, { robbed: now() })
      const worked = random(100) < 40
      const [from, to] = worked ? [victim, me] : [me, victim]
      const amount = Math.max(1, Math.floor(balance(from) * (10 + random(21)) / 100))
      coins.add(chatId, from, -amount)
      coins.add(chatId, to, amount)
      await send({ text: oneOf(worked ? LINES.robbed : LINES.robFailed)(tag(victim[0]), amount), mentions: [victim[0]] })
    }),

    rich: inGroup(async ({ group }) => {
      const mentions = []
      const show = ids => activity.nameOf(chatId, ids) || (mentions.push(ids[0]), tag(ids[0]))
      const ranking = group.people.map(ids => ({ ids, has: balance(ids), played: coins.get(chatId, ids, 'ids') }))
        .filter(({ played }) => played).sort((a, b) => b.has - a.has).slice(0, LISTED)
      if (!ranking.length) return say(LINES.richEmpty)
      await send({ text: [LINES.richTitle, ...ranking.map(({ ids, has }, index) => `${index + 1}. ${show(ids)} *${has}*`)].join('\n'), mentions })
    })
  }
}

/** Plays a hangman guess and pays for it. Returns what to say, or nothing when the game is already over. */
export function playGuess({ hangman, coins, chatId, sender, name, text }) {
  const { result, letter, word, found, board, drawing } = hangman.guess(chatId, text) ?? {}
  if (!result) return ''
  const earned = result === 'right' ? found * PER_LETTER : result === 'won' ? found * PER_LETTER + WORD_BONUS : 0
  if (earned) coins.add(chatId, sender, earned)
  const who = name.replace(/[*_~]/g, '').trim() || 'someone'
  return {
    repeat: () => LINES.hangRepeat(letter),
    right: () => `${LINES.hangRight(who, letter, earned)}\n${board}`,
    wrong: () => `${LINES.hangWrong(letter)}\n${board}`,
    lost: () => `${LINES.hangLost(word)}\n${drawing}`,
    won: () => LINES.hangWon(who, word, earned)
  }[result]()
}

/** Settles a right answer to /flag. Returns what to say, or nothing when someone else was faster. */
export function winFlag({ flags, coins, chatId, sender, name, text }) {
  const country = flags.win(chatId, text)
  if (!country) return ''
  coins.add(chatId, sender, FLAG_PRIZE)
  return LINES.flagWon(name.replace(/[*_~]/g, '').trim() || 'someone', country, FLAG_PRIZE)
}
