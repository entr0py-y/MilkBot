import { readFileSync } from 'node:fs'
import { nextDraw } from './lottery.js'
import { GAME_TITLES } from './play.js'
import { WINS } from './stones.js'
import { rankOf, standingOf, xpBoard } from './xp.js'

/** What is worth telling the page about right away. The clock, memory, battery, message counts, XP and what's on people's pages drift all the time, so they wait for the next regular one. A new page doesn't. */
const changesOf = ({ at, bot: { memoryMb, battery, startedAt, ...bot } = {}, boards: { messages, xp, ...boards } = {}, players = {}, ...rest } = {}) => JSON.stringify({ bot, boards, pages: Object.keys(players), ...rest })

/**
 * Sends a snapshot of the bot to its live page: within a few seconds of something changing, and once a minute anyway, so the page knows it's there and
 * still has the last state when the phone is gone. After a failure it leaves it alone for a while.
 * What goes there is public: names people call themselves, counts, and the bot's own health. Never numbers, group names or what anyone said.
 */
export function createLive({ url = '', token = '', snapshot, post = fetch, every = 3000, beat = 60_000, rest = 30_000, repeat = setInterval, now = Date.now }) {
  const isOn = Boolean(url && token)
  let told = '', toldAt = -Infinity, waitUntil = 0, isSending = false, isStopped = false

  async function send(body) {
    try {
      const response = await post(url, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) })
      return response.ok
    } catch {
      // Without internet the page just shows the last one it got.
      return false
    }
  }

  /** Looks whether there is something new to say, and says it. */
  async function tick() {
    if (!isOn || isStopped || isSending || now() < waitUntil) return false
    isSending = true
    try {
      const made = await snapshot(), changes = changesOf(made)
      if (changes === told && now() - toldAt < beat) return false
      if (!await send(made)) { waitUntil = now() + rest; return false }
      told = changes
      toldAt = now()
      return true
    } catch {
      waitUntil = now() + rest
      return false
    } finally {
      isSending = false
    }
  }

  return {
    isOn,
    start() {
      if (!isOn) return
      tick()
      repeat(() => tick(), every)?.unref?.()
    },
    tick,
    /** Sends one now, whatever changed. With `stopped` it's the last one, so nothing after it says otherwise. */
    async push(extra = {}) {
      if (!isOn) return false
      if (extra.stopped) isStopped = true
      try { return await send({ ...await snapshot(), ...extra }) } catch { return false }
    }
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

const cleanName = name => (name ?? '').replace(/[*_~`]/g, '').trim() || 'someone'

/**
 * The page of everyone who got a link to one, by its code. Only whoever has the code sees it, the live page never lists them.
 * Like the rest, names and counts. Nothing about who they are married to, that stays in its group.
 */
export function pagesOf({ stones, people, coins, activity, cards, poke }) {
  return Object.fromEntries((stones.paged?.() ?? []).map(({ page, ids, name }) => {
    const { total, parts, rank, place, people: ranked } = standingOf({ stones, poke }, ids), counts = stones.countsOf(ids), all = stones.of(ids)
    const { badges = 0, dex = 0 } = poke?.progress(ids) ?? {}, money = coins.standing(ids)
    return [page, {
      name: cleanName(name || people?.nameOf?.(ids)),
      xp: total, place, people: ranked, rank: { emoji: rank.emoji, name: rank.name, at: rank.at }, next: rank.next && { emoji: rank.next.emoji, name: rank.next.name, at: rank.next.at }, parts,
      coins: coins.balance(null, ids), coinRank: money.rank, week: activity?.everywhere?.(ids) ?? 0, cards: cards?.everywhere(ids).length ?? 0, badges, dex,
      wins: Object.entries(WINS).map(([what, game]) => ({ title: GAME_TITLES[game] ?? game, count: counts[what] ?? 0 })).filter(({ count }) => count).sort((a, b) => b.count - a.count),
      stones: all.filter(({ has }) => has).map(({ name: stone, colour }) => ({ name: stone, colour })), totalStones: all.length
    }]
  }))
}

/** What the live page shows. Public, so only names people gave themselves and counts: no numbers, no group names, nothing anyone wrote. */
export function snapshotOf({ bot, stones, people, coins, usage, poke, lottery, trouble, activity, cards, now = Date.now() }) {
  const named = ids => stones.nameOf?.(ids) || people?.nameOf?.(ids) || ''
  const played = stones.totals(), money = coins.totals(), all = usage.totals([...played.active, ...money.active, ...poke.players()])
  return {
    at: now,
    bot,
    totals: { users: all.users, commands: all.commands, today: all.today, sent: all.sent, chats: all.chats, stickers: all.stickers, songs: all.songs, coins: money.coins, claims: played.claims, since: all.since },
    commands: Object.entries(usage.counts()).sort(([, a], [, b]) => b - a).slice(0, 12).map(([name, count]) => ({ name, count })),
    boards: {
      xp: boardOf(stones.everyone ? xpBoard({ stones, poke }).map(({ name, ids, total }) => ({ name, ids, count: total, badge: rankOf(total).emoji, rank: rankOf(total).name })) : [], named),
      coins: boardOf(coins.ranking(10).map(({ ids, coins: count }) => ({ ids, count })), named),
      stones: boardOf(stones.ranking(null), named),
      wins: boardOf(stones.winsRanking(null, 10).map(({ name, ids, total }) => ({ name, ids, count: total })), named),
      messages: boardOf(stones.countRanking('messages', 10), named),
      poke: boardOf(poke.ranking().map(({ name, ids, badges, caught, level }) => ({ name, ids, count: badges, caught, level })), named),
      games: Object.fromEntries(Object.entries(GAME_TITLES).map(([game, title]) => [game, { title, rows: boardOf(stones.gameRanking(null, game, 10), named) }]).filter(([, { rows }]) => rows.length))
    },
    lottery: { ...lottery.overview(), drawAt: nextDraw(now) },
    problems: trouble.list().map(({ what, count, at, isFixed }) => ({ what, count, at, isFixed })),
    players: pagesOf({ stones, people, coins, activity, cards, poke })
  }
}
