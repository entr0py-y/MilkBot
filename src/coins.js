import path from 'node:path'
import { DATA_DIR } from './config.js'
import { findPerson, openForEveryone, openStore } from './store.js'

const START = 100
/** How many games a day can pay someone coins. Any more are just for fun. */
export const PAID_GAMES = 3

/** Two wallets of the same person. What everyone starts with only counts once. */
function merge(wallet, other) {
  const [latest, before] = (other.daily ?? '') > (wallet.daily ?? '') ? [other, wallet] : [wallet, other]
  const facts = {
    coins: Math.max(0, wallet.coins + other.coins - START),
    ...(latest.daily && { daily: latest.daily, streak: latest.daily === before.daily ? Math.max(latest.streak ?? 1, before.streak ?? 1) : latest.streak })
  }
  for (const when of ['robbed', 'robbedAt', 'betAt']) if (wallet[when] || other[when]) facts[when] = Math.max(wallet[when] ?? 0, other[when] ?? 0)
  if (wallet.games && other.games) facts.games = wallet.games.day === other.games.day ? { day: wallet.games.day, count: (wallet.games.count ?? 0) + (other.games.count ?? 0), keys: [...wallet.games.keys ?? [], ...other.games.keys ?? []] } : wallet.games.day > other.games.day ? wallet.games : other.games
  Object.assign(wallet, { ...other, ...wallet, ...facts })
}

/**
 * Play money. It can't be bought or cashed in. A wallet belongs to all of a person's ids, and is the same one in every group,
 * so the group that everything here is told about first makes no difference.
 */
export function createCoins(file = path.join(DATA_DIR, 'coins.json')) {
  const store = openStore(file), wallets = openForEveryone(store), { save } = store
  const find = (group, ids) => findPerson(wallets, ids, merge)
  const open = (group, ids) => {
    let wallet = find(group, ids)
    if (!wallet) wallets.push(wallet = { ids: [], coins: START })
    // WhatsApp sometimes shows only one of a person's ids. Knowing them all keeps anyone from ending up with two wallets.
    wallet.ids = [...new Set([...wallet.ids, ...ids])]
    return wallet
  }
  // Everyone who played in several groups.
  for (const { ids } of [...wallets]) find(null, ids)

  return {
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
    add(group, ids, amount) {
      const wallet = open(group, ids)
      wallet.coins = Math.max(0, wallet.coins + amount)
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
    earn(group, ids, prize, day, game = null) {
      const { ok, last } = this.claim(group, ids, day, game)
      if (!ok) return { paid: 0, full: true }
      const wallet = open(group, ids)
      wallet.coins += prize
      save()
      return { paid: prize, full: last }
    },
    /** Small facts next to the coins, like when someone last robbed. */
    get: (group, ids, name) => find(group, ids)?.[name],
    set(group, ids, facts) {
      Object.assign(open(group, ids), facts)
      save()
    }
  }
}
