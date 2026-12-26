import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { DATA_DIR } from './config.js'

const START = 100

/** Play money, separate for every group. It can't be bought or cashed in. A wallet belongs to all of a person's ids. */
export function createCoins(file = path.join(DATA_DIR, 'coins.json')) {
  let groups = {}
  try {
    groups = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    if (error.code !== 'ENOENT') {
      // Kept aside, so nobody's coins are overwritten by a fresh start.
      console.error('Could not read the coins, starting fresh.')
      renameSync(file, `${file}.broken`)
    }
  }
  const save = () => {
    writeFileSync(`${file}.tmp`, JSON.stringify(groups), { mode: 0o600 })
    renameSync(`${file}.tmp`, file)
  }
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
