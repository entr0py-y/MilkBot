import path from 'node:path'
import { DATA_DIR } from './config.js'
import { POWERS } from './powers.js'
import { findPerson, openForEveryone, openStore } from './store.js'

const START = 1000
/** How many games a day can pay someone coins. Any more are just for fun. */
export const PAID_GAMES = 3
/** A new wallet can't hand out coins for this long, or extra numbers would be free money. */
const NEW_MS = 24 * 60 * 60_000
/** The last changes kept for /log, per wallet. */
const LOG_MOST = 150

/** Moves coins, and writes it down: what changed, the balance after, and why (`/log` shows it). Only a real change is written. */
function change(wallet, amount, why = 'other', at = Date.now()) {
  const before = wallet.coins
  wallet.coins = Math.max(0, before + amount)
  const moved = wallet.coins - before
  if (moved) wallet.log = [...(wallet.log ?? []).slice(1 - LOG_MOST), { at, amount: moved, balance: wallet.coins, why }]
  return wallet.coins
}

/** Two wallets of the same person. What everyone starts with only counts once. */
function merge(wallet, other) {
  const [latest, before] = (other.daily ?? '') > (wallet.daily ?? '') ? [other, wallet] : [wallet, other]
  const facts = {
    coins: Math.max(0, wallet.coins + other.coins - START),
    ...(latest.daily && { daily: latest.daily, streak: latest.daily === before.daily ? Math.max(latest.streak ?? 1, before.streak ?? 1) : latest.streak })
  }
  // As old as the older one. Wallets from before this was kept have no time, and are old enough.
  facts.since = wallet.since && other.since ? Math.min(wallet.since, other.since) : undefined
  for (const when of ['robbed', 'robbedAt', 'betAt']) if (wallet[when] || other[when]) facts[when] = Math.max(wallet[when] ?? 0, other[when] ?? 0)
  if (wallet.robbedOn && other.robbedOn) facts.robbedOn = wallet.robbedOn.day === other.robbedOn.day ? { day: wallet.robbedOn.day, count: wallet.robbedOn.count + other.robbedOn.count } : wallet.robbedOn.day > other.robbedOn.day ? wallet.robbedOn : other.robbedOn
  if (wallet.games && other.games) facts.games = wallet.games.day === other.games.day ? { day: wallet.games.day, count: (wallet.games.count ?? 0) + (other.games.count ?? 0), keys: [...wallet.games.keys ?? [], ...other.games.keys ?? []] } : wallet.games.day > other.games.day ? wallet.games : other.games
  // Both loans are still owed, and the bank comes when the first one is due.
  if (wallet.loan && other.loan) facts.loan = { ...wallet.loan, owes: wallet.loan.owes + other.loan.owes, due: Math.min(wallet.loan.due, other.loan.due), late: Boolean(wallet.loan.late || other.loan.late) }
  else facts.loan = wallet.loan ?? other.loan
  // Power-ups from the shop: whichever has more left.
  for (const { id: power } of POWERS) if (wallet[power] || other[power]) facts[power] = Math.max(wallet[power] ?? 0, other[power] ?? 0)
  if (wallet.cooling || other.cooling) facts.cooling = [...wallet.cooling ?? [], ...other.cooling ?? []]
  if (wallet.powerDays || other.powerDays) facts.powerDays = { ...other.powerDays, ...wallet.powerDays }
  // Both statements, in the order they happened.
  facts.log = [...wallet.log ?? [], ...other.log ?? []].sort((a, b) => a.at - b.at).slice(-LOG_MOST)
  Object.assign(wallet, { ...other, ...wallet, ...facts })
}

/**
 * Play money. It can't be bought or cashed in. A wallet belongs to all of a person's ids, and is the same one in every group,
 * so the group that everything here is told about first makes no difference.
 */
export function createCoins(file = path.join(DATA_DIR, 'coins.json'), { now = Date.now } = {}) {
  const store = openStore(file), wallets = openForEveryone(store), { save } = store
  const find = (group, ids) => findPerson(wallets, ids, merge)
  const moves = (wallet, amount, why) => change(wallet, amount, why, now())
  const open = (group, ids) => {
    let wallet = find(group, ids)
    if (!wallet) wallets.push(wallet = { ids: [], coins: START, since: now() })
    // WhatsApp sometimes shows only one of a person's ids. Knowing them all keeps anyone from ending up with two wallets.
    wallet.ids = [...new Set([...wallet.ids, ...ids])]
    return wallet
  }
  // Everyone who played in several groups.
  for (const { ids } of [...wallets]) find(null, ids)

  return {
    now,
    /** Whether someone ever used their coins. */
    hasPlayed: (group, ids) => Boolean(find(group, ids)),
    /** Everyone starts with some, even before their first command. */
    balance: (group, ids) => find(group, ids)?.coins ?? START,
    /** Where someone stands among everyone who ever played, as { rank, people }. Without a wallet they have no rank. */
    standing(ids) {
      const own = find(null, ids)
      return { rank: own ? 1 + wallets.filter(({ coins }) => coins > own.coins).length : null, people: wallets.length }
    },
    /** The richest of everyone who ever played, in every group. */
    ranking: (limit = 10) => wallets.toSorted((a, b) => b.coins - a.coins).slice(0, limit).map(({ ids, coins }) => ({ ids, coins })),
    /** All coins together, how often /daily ran at least, and the ids of whoever used them. Being robbed or given some also opens a wallet, and isn't using it. */
    totals: () => ({ dailies: wallets.reduce((sum, { daily, streak }) => sum + (daily ? streak ?? 1 : 0), 0), coins: wallets.reduce((sum, { coins }) => sum + coins, 0), active: wallets.filter(({ daily, betAt, givenOn }) => daily || betAt || givenOn).map(({ ids }) => ids) }),
    add(group, ids, amount, why) {
      const wallet = open(group, ids)
      moves(wallet, amount, why)
      save()
      return wallet.coins
    },
    /**
     * Takes one of today's paid games for someone, and returns { ok, last }. `game` names a game that pays more than once, like a hangman word,
     * so all of it counts as one.
     */
    claim(group, ids, day, game = null) {
      const wallet = open(group, ids)
      const today = wallet.games?.day === day ? wallet.games : {}
      const count = today.count ?? 0, keys = today.keys ?? []
      if (game && keys.includes(game)) return { ok: true, last: false }
      if (count >= PAID_GAMES) return { ok: false, last: false }
      wallet.games = { day, count: count + 1, keys: game ? [...keys, game] : keys }
      save()
      return { ok: true, last: count + 1 === PAID_GAMES }
    },
    /** How many more games can pay someone today. */
    paidGamesLeft: (group, ids, day) => { const games = find(group, ids)?.games; return PAID_GAMES - (games?.day === day ? games.count ?? 0 : 0) },
    /** Pays for a game, when it's one of today's paid ones. Returns what was really paid, and whether that was the last paid game. */
    earn(group, ids, prize, day, game = null, why = 'game prize') {
      const { ok, last } = this.claim(group, ids, day, game)
      if (!ok) return { paid: 0, full: true }
      const wallet = open(group, ids)
      moves(wallet, prize, why)
      save()
      return { paid: prize, full: last }
    },
    /** What keeps someone from handing coins to others, as { wait, owes }. `wait` is how long a new wallet has to, in milliseconds. With a loan open they can't, or the bank would find nothing. How much they hand over is up to them. */
    handing(group, ids) {
      const wallet = find(group, ids)
      return { wait: wallet ? Math.max(0, (wallet.since ?? 0) + NEW_MS - now()) : NEW_MS, owes: wallet?.loan?.owes ?? 0 }
    },
    /** Everyone with a loan. */
    owing: () => wallets.filter(({ loan }) => loan).map(({ ids, loan }) => ({ ids, loan })),
    /** Every person's coin log, for counting old gives and robs. */
    logs: () => wallets.filter(({ log }) => log?.length).map(({ ids, log }) => ({ ids, log })),
    /** Hands coins from one person to another. */
    pass(group, from, to, amount, day, { out = 'gave coins', in: into = 'got coins' } = {}) {
      const giver = open(group, from)
      moves(giver, -amount, out)
      giver.givenOn = day
      moves(open(group, to), amount, into)
      save()
    },
    /** Everything that moved, for /log: the last changes, oldest first, with the balance and what the bank is owed. */
    statement(group, ids, count = 15) {
      const wallet = find(group, ids)
      return { balance: wallet?.coins ?? START, owes: wallet?.loan?.owes ?? 0, entries: (wallet?.log ?? []).slice(-count) }
    },
    /** Lets everyone who already had their /daily or /dice on a day have it once more. A streak neither grows nor breaks, and the dice game gives back the paid game it took. Returns how many people that is. */
    again(day) {
      const had = wallets.filter(({ daily, diceDay }) => daily === day || diceDay === day)
      for (const wallet of had) {
        if (wallet.daily === day) wallet.again = day
        if (wallet.diceDay !== day) continue
        delete wallet.diceDay
        if (wallet.games?.day === day) wallet.games.count = Math.max(0, (wallet.games.count ?? 0) - 1)
      }
      save()
      return had.length
    },
    /** Small facts next to the coins, like when someone last robbed. */
    get: (group, ids, name) => find(group, ids)?.[name],
    set(group, ids, facts) {
      Object.assign(open(group, ids), facts)
      save()
    }
  }
}
