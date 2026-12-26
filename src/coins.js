import path from 'node:path'
import { DATA_DIR } from './config.js'
import { openStore } from './store.js'

const START = 100

/** Play money, separate for every group. It can't be bought or cashed in. A wallet belongs to all of a person's ids. */
export function createCoins(file = path.join(DATA_DIR, 'coins.json')) {
  const { data: groups, save } = openStore(file)
  const find = (group, ids) => groups[group]?.find(wallet => wallet.ids.some(id => ids.includes(id)))
  const open = (group, ids) => {
    let wallet = find(group, ids)
    if (!wallet) (groups[group] ??= []).push(wallet = { ids: [...ids], coins: START })
    return wallet
  }

  return {
    /** Everyone starts with some, even before their first command. */
    balance: (group, ids) => find(group, ids)?.coins ?? START,
    add(group, ids, amount) {
      const wallet = open(group, ids)
      wallet.coins = Math.max(0, wallet.coins + amount)
      save()
      return wallet.coins
    },
    /** Small facts next to the coins, like when someone last robbed. */
    get: (group, ids, name) => find(group, ids)?.[name],
    set(group, ids, facts) {
      Object.assign(open(group, ids), facts)
      save()
    }
  }
}
