import { readFileSync } from 'node:fs'
import { nextDraw } from './lottery.js'
import { GAME_TITLES } from './play.js'

/**
 * Sends a snapshot of the bot to its live page now and then, so the page still knows the last state when the phone is gone.
 * What goes there is public: names people call themselves, counts, and the bot's own health. Never numbers, group names or what anyone said.
 */
export function createLive({ url = '', token = '', snapshot, post = fetch, every = 30_000, repeat = setInterval }) {
  async function push(extra = {}) {
    if (!url || !token) return false
    try {
      const body = JSON.stringify({ ...await snapshot(), ...extra })
      const response = await post(url, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(10_000) })
      return response.ok
    } catch {
      // Without internet the page just shows the last one it got.
      return false
    }
  }
  return {
    isOn: Boolean(url && token),
    start() {
      if (!url || !token) return
      push()
      repeat(() => push(), every)?.unref?.()
    },
    push
  }
}

/** The phone's battery in percent, where Android lets anyone read it. Null elsewhere. */
export function batteryLevel(file = '/sys/class/power_supply/battery/capacity') {
  try {
    const level = Number(readFileSync(file, 'utf8').trim())
    return Number.isFinite(level) && level >= 0 && level <= 100 ? level : null
  } catch {
    return null
  }
}

/** One board for the page: names and counts, and nothing else of a person. */
export const boardOf = (rows, named, limit = 10) => rows.slice(0, limit).map(({ name, ids, count, games, ...rest }) => ({ name: (name || named(ids) || 'someone').replace(/[*_~`]/g, '').trim() || 'someone', count, ...rest }))

/** What the live page shows. Public, so only names people gave themselves and counts: no numbers, no group names, nothing anyone wrote. */
export function snapshotOf({ bot, stones, people, coins, usage, poke, lottery, trouble, now = Date.now() }) {
  const named = ids => stones.nameOf?.(ids) || people?.nameOf?.(ids) || ''
  const played = stones.totals(), money = coins.totals(), all = usage.totals([...played.active, ...money.active, ...poke.players()])
  return {
    at: now,
    bot,
    totals: { users: all.users, commands: all.commands, today: all.today, sent: all.sent, chats: all.chats, stickers: all.stickers, songs: all.songs, coins: money.coins, claims: played.claims, since: all.since },
    commands: Object.entries(usage.counts()).sort(([, a], [, b]) => b - a).slice(0, 12).map(([name, count]) => ({ name, count })),
    boards: {
      coins: boardOf(coins.ranking(10).map(({ ids, coins: count }) => ({ ids, count })), named),
      stones: boardOf(stones.ranking(null), named),
      wins: boardOf(stones.winsRanking(null, 10).map(({ name, ids, total }) => ({ name, ids, count: total })), named),
      messages: boardOf(stones.countRanking('messages', 10), named),
      poke: boardOf(poke.ranking().map(({ name, ids, badges, caught, level }) => ({ name, ids, count: badges, caught, level })), named),
      games: Object.fromEntries(Object.entries(GAME_TITLES).map(([game, title]) => [game, { title, rows: boardOf(stones.gameRanking(null, game, 10), named) }]).filter(([, { rows }]) => rows.length))
    },
    lottery: { ...lottery.overview(), drawAt: nextDraw(now) },
    problems: trouble.list().map(({ what, count, at, isFixed }) => ({ what, count, at, isFixed }))
  }
}
