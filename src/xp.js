import { WINS } from './stones.js'

/**
 * Experience and ranks. XP is never stored: it's worked out from what the bot has counted about someone anyway, so everyone got theirs from the start
 * for what they had already done, and it can't drift from the records.
 */
export const RANKS = [
  { at: 0, emoji: '🍼', name: 'Sippy', bet: 500 },
  { at: 250, emoji: '🥛', name: 'Milk', bet: 750 },
  { at: 750, emoji: '🍓', name: 'Strawberry Milk', bet: 1000 },
  { at: 1500, emoji: '🧋', name: 'Milkshake', bet: 1500 },
  { at: 3000, emoji: '🍦', name: 'Soft Serve', bet: 2000 },
  { at: 6000, emoji: '🧈', name: 'Butter', bet: 3000 },
  { at: 12000, emoji: '🧀', name: 'Aged Cheese', bet: 4000 },
  { at: 25000, emoji: '👑', name: 'Milk Lord', bet: 5000 }
]

/** The rank for this much XP, and the next one up, or null at the top. */
export function rankOf(xp) {
  const index = RANKS.findLastIndex(({ at }) => xp >= at)
  return { ...RANKS[index], next: RANKS[index + 1] ?? null }
}

const sum = (counts, names) => names.reduce((all, name) => all + (counts[name] ?? 0), 0)
/** What earns XP: how many of them someone has, and what each is worth. */
const SOURCES = [
  { emoji: '💬', label: 'messages', each: 1, count: ({ counts }) => counts.messages ?? 0 },
  { emoji: '⌨️', label: 'commands', each: 2, count: ({ counts }) => counts.commands ?? 0 },
  { emoji: '🎨', label: 'stickers made', each: 3, count: ({ counts }) => counts.stickers ?? 0 },
  { emoji: '🎵', label: 'songs', each: 3, count: ({ counts }) => counts.songs ?? 0 },
  { emoji: '📌', label: 'quotes', each: 3, count: ({ counts }) => counts.quotes ?? 0 },
  { emoji: '🎮', label: 'games played', each: 10, count: ({ counts }) => sum(counts, Object.keys(counts).filter(name => name.startsWith('played:'))) },
  { emoji: '🏆', label: 'games won', each: 25, count: ({ counts }) => sum(counts, [...Object.keys(WINS), 'duelsWon']) },
  { emoji: '🚩', label: 'flags named', each: 5, count: ({ counts }) => counts.flags ?? 0 },
  { emoji: '🎲', label: 'bets and robberies', each: 2, count: ({ counts }) => sum(counts, ['betsWon', 'betsLost', 'robberies', 'robFails']) },
  // The card game is gone, but nobody loses the rank they got with it.
  { emoji: '🃏', label: 'old hero cards', each: 15, count: ({ counts }) => counts.claims ?? 0 },
  { emoji: '🔁', label: 'trades', each: 10, count: ({ counts }) => sum(counts, ['cardTrades', 'pokeTrades']) },
  { emoji: '🏅', label: 'gym badges', each: 150, count: ({ badges }) => badges },
  { emoji: '📕', label: 'pokemon caught', each: 10, count: ({ dex }) => dex },
  { emoji: '💎', label: 'stones', each: 100, count: ({ stones }) => stones }
]

/** Someone's XP and where it came from, biggest first. */
export function xpOf({ counts = {}, stones = 0, badges = 0, dex = 0 }) {
  const parts = SOURCES.map(({ emoji, label, each, count }) => {
    const number = count({ counts, stones, badges, dex })
    return { emoji, label, count: number, xp: number * each }
  }).filter(({ xp }) => xp).sort((a, b) => b.xp - a.xp)
  return { total: parts.reduce((all, { xp }) => all + xp, 0), parts }
}

/** Everyone with any XP, the most first. */
export function xpBoard({ stones, poke }) {
  return stones.everyone().map(({ name, ids, counts, owned }) => ({ name, ids, ...xpOf({ counts, stones: owned, ...poke?.progress(ids) }) }))
    .filter(({ total }) => total).sort((a, b) => b.total - a.total)
}

/** One person's XP, rank and place among everyone. */
export function standingOf({ stones, poke }, ids) {
  const board = xpBoard({ stones, poke }), at = board.findIndex(entry => entry.ids.some(id => ids.includes(id)))
  const { total, parts } = at < 0 ? xpOf(poke?.progress(ids) ?? {}) : board[at]
  return { total, parts, rank: rankOf(total), place: at < 0 ? null : at + 1, people: board.length }
}

/** The most someone may put on one game. Their rank decides. Without any records there is no rank to go by. */
export const betMost = (records, ids) => records.stones?.everyone ? standingOf(records, ids).rank.bet : RANKS.at(-1).bet
