import path from 'node:path'
import { DATA_DIR } from './config.js'
import { openStore } from './store.js'

const START = 100
/** The most a person can win from games in one day, in each group. */
export const GAME_LIMIT = 200

/** Play money, separate for every group. It can't be bought or cashed in. A wallet belongs to all of a person's ids. */
export function createCoins(file = path.join(DATA_DIR, 'coins.json')) {
  const { data: groups, save } = openStore(file)
  const find = (group, ids) => {
    const [wallet, ...others] = (groups[group] ?? []).filter(wallet => wallet.ids.some(id => ids.includes(id)))
    // Seen under one id first and under the other one later, someone has two. What everyone starts with only counts once.
    for (const other of others) {
      const coins = Math.max(0, wallet.coins + other.coins - START)
      if (other.games && other.games.day === wallet.games?.day) wallet.games.won += other.games.won
      Object.assign(wallet, { ...other, ...wallet, coins, ids: [...new Set([...wallet.ids, ...other.ids])] })
      groups[group].splice(groups[group].indexOf(other), 1)
    }
    return wallet
  }
  const open = (group, ids) => {
    let wallet = find(group, ids)
    if (!wallet) (groups[group] ??= []).push(wallet = { ids: [], coins: START })
    // WhatsApp sometimes shows only one of a person's ids. Knowing them all keeps anyone from ending up with two wallets.
    wallet.ids = [...new Set([...wallet.ids, ...ids])]
    return wallet
  }

  return {
    /** Whether someone ever used their coins here. */
    hasPlayed: (group, ids) => Boolean(find(group, ids)),
    /** Everyone starts with some, even before their first command. */
    balance: (group, ids) => find(group, ids)?.coins ?? START,
    add(group, ids, amount) {
      const wallet = open(group, ids)
      wallet.coins = Math.max(0, wallet.coins + amount)
      save()
      return wallet.coins
    },
    /** Pays for a game, up to the daily limit. Returns what was really paid, and whether that was the last of it for today. */
    earn(group, ids, prize, day) {
      const wallet = open(group, ids)
      const before = wallet.games?.day === day ? wallet.games.won : 0
      const paid = Math.max(0, Math.min(prize, GAME_LIMIT - before))
      wallet.games = { day, won: before + paid }
      wallet.coins += paid
      save()
      return { paid, full: before + paid >= GAME_LIMIT }
    },
    /** Small facts next to the coins, like when someone last robbed. */
    get: (group, ids, name) => find(group, ids)?.[name],
    set(group, ids, facts) {
      Object.assign(open(group, ids), facts)
      save()
    }
  }
}
