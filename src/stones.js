import { randomBytes } from 'node:crypto'
import { findPerson, openForEveryone } from './store.js'

/**
 * Every stone: `needs` is what gets counted, and `goal` how much of it. Things that can be looked up, like how many heroes someone
 * has, come from `lookUp`. Everything else is counted when it happens. Names are only used once.
 */
export const STONES = [
  { kind: 'Heroes', name: 'First Light', colour: '#ffe08a', needs: 'claims', goal: 1, how: 'claim your first hero' },
  { kind: 'Heroes', name: 'Quintet', colour: '#8fe0a4', needs: 'heroes', goal: 5, how: 'own 5 different heroes' },
  { kind: 'Heroes', name: 'Vault', colour: '#5fa8ff', needs: 'heroes', goal: 25, how: 'own 25 different heroes' },
  { kind: 'Heroes', name: 'Pantheon', colour: '#b98bff', needs: 'heroes', goal: 100, how: 'own 100 different heroes' },
  { kind: 'Heroes', name: 'Sunfire', colour: '#ffb52e', needs: 'fives', goal: 1, how: 'get a 5 star hero' },
  { kind: 'Heroes', name: 'Prism', colour: '#ff7bd5', needs: 'sixes', goal: 1, how: 'get a 6 star hero' },
  { kind: 'Heroes', name: 'Lightning', colour: '#fff04d', needs: 'quick', goal: 1, how: 'name a hero within 10 seconds' },
  { kind: 'Heroes', name: 'Oracle', colour: '#6fe3e1', needs: 'clean', goal: 10, how: 'name 10 heroes on your first try' },
  { kind: 'Heroes', name: 'Twinverse', colour: '#ff6b6b', needs: 'both', goal: 10, how: 'own 10 Marvel and 10 DC heroes' },
  { kind: 'Heroes', name: 'Pact', colour: '#c9a27a', needs: 'cardTrades', goal: 3, how: 'trade cards 3 times' },
  { kind: 'Heroes', name: 'Forge', colour: '#ff7a3d', needs: 'level', goal: 5, how: 'bring a hero to level 5' },
  { kind: 'Heroes', name: 'Gladiator', colour: '#d64545', needs: 'cardWins', goal: 3, how: 'win 3 card fights' },
  { kind: 'Heroes', name: 'Crown', colour: '#ffd700', needs: 'royal', goal: 6, how: 'have a deck of 6 with 5 stars or more' },

  { kind: 'Coins', name: 'Copper', colour: '#c77b4a', needs: 'coins', goal: 500, how: 'have 500 coins' },
  { kind: 'Coins', name: 'Dragon', colour: '#2fbf71', needs: 'coins', goal: 5000, how: 'have 5000 coins' },
  { kind: 'Coins', name: 'Ember', colour: '#ff5a36', needs: 'streak', goal: 7, how: 'take /daily 7 days in a row' },
  { kind: 'Coins', name: 'Everflame', colour: '#ff2d6f', needs: 'streak', goal: 30, how: 'take /daily 30 days in a row' },
  { kind: 'Coins', name: 'Fortune', colour: '#7ddc4a', needs: 'highRoll', goal: 1, how: 'win a bet of 500' },
  { kind: 'Coins', name: 'Shadow', colour: '#6b5b95', needs: 'robberies', goal: 3, how: 'rob 3 people and get away' },
  { kind: 'Coins', name: 'Dust', colour: '#a39e93', needs: 'broke', goal: 1, how: 'bet until you have nothing left' },
  { kind: 'Coins', name: 'Tycoon', colour: '#f2c14e', needs: 'coins', goal: 20000, how: 'have 20000 coins' },
  { kind: 'Coins', name: 'Gambler', colour: '#e05297', needs: 'betsWon', goal: 25, how: 'win 25 bets' },
  { kind: 'Coins', name: 'Snake Eyes', colour: '#e9c46a', needs: 'diceTop', goal: 1, how: 'climb all the way to 100x in /dice' },
  { kind: 'Coins', name: 'Jailbird', colour: '#8d99ae', needs: 'robFails', goal: 5, how: 'get caught robbing 5 times' },

  { kind: 'Games', name: 'Gallows', colour: '#9c6b4f', needs: 'words', goal: 3, how: 'finish 3 hangman words' },
  { kind: 'Games', name: 'Lexicon', colour: '#4f8fc0', needs: 'words', goal: 25, how: 'finish 25 hangman words' },
  { kind: 'Games', name: 'Compass', colour: '#e8c468', needs: 'flags', goal: 3, how: 'name 3 flags first' },
  { kind: 'Games', name: 'Atlas', colour: '#3d9be9', needs: 'flags', goal: 25, how: 'name 25 flags first' },
  { kind: 'Games', name: 'Comet', colour: '#ff9f1c', needs: 'flagWins', goal: 3, how: 'win 3 flag races' },
  { kind: 'Games', name: 'Shade', colour: '#7b6cf6', needs: 'pokeGuessWins', goal: 3, how: 'win 3 /pokeguess quizzes' },
  { kind: 'Games', name: 'Lens', colour: '#4cc9f0', needs: 'zoomWins', goal: 3, how: 'win 3 /zoom games' },
  { kind: 'Games', name: 'Bullseye', colour: '#e63946', needs: 'closestWins', goal: 3, how: 'win 3 /closest games' },
  { kind: 'Games', name: 'Abacus', colour: '#43aa8b', needs: 'mathWins', goal: 3, how: 'win 3 math races' },
  { kind: 'Games', name: 'Blast', colour: '#ff5400', needs: 'bombWins', goal: 3, how: 'win 3 /bomb games' },
  { kind: 'Games', name: 'Nomad', colour: '#90be6d', needs: 'gamesWon', goal: 6, how: 'win at least once in 6 different games' },
  { kind: 'Games', name: 'Champion', colour: '#ffc300', needs: 'gameWins', goal: 50, how: 'win 50 games of any kind' },

  { kind: 'Journey', name: 'Pathfinder', colour: '#8bc34a', needs: 'badges', goal: 1, how: 'win your first /poke badge' },
  { kind: 'Journey', name: 'Summit', colour: '#cfd8dc', needs: 'badges', goal: 8, how: 'win all 8 /poke badges' },
  { kind: 'Journey', name: 'Wildheart', colour: '#66bb6a', needs: 'dex', goal: 10, how: 'catch 10 different ones in /poke' },
  { kind: 'Journey', name: 'Menagerie', colour: '#26a69a', needs: 'dex', goal: 40, how: 'catch 40 different ones in /poke' },
  { kind: 'Journey', name: 'Rival', colour: '#ef5350', needs: 'pokeWins', goal: 3, how: 'beat friends in 3 /poke battles' },
  { kind: 'Journey', name: 'Bond', colour: '#f48fb1', needs: 'pokeTrades', goal: 1, how: 'trade with a friend in /poke' },

  { kind: 'Group', name: 'Echo', colour: '#90caf9', needs: 'messages', goal: 100, how: 'send 100 messages' },
  { kind: 'Group', name: 'Roar', colour: '#ff8a65', needs: 'messages', goal: 1000, how: 'send 1000 messages' },
  { kind: 'Group', name: 'Myth', colour: '#ba68c8', needs: 'messages', goal: 10000, how: 'send 10000 messages' },
  { kind: 'Group', name: 'Memory', colour: '#80deea', needs: 'quotes', goal: 5, how: 'save 5 messages with /quote' },
  { kind: 'Group', name: 'Heart', colour: '#ff4d6d', needs: 'married', goal: 1, how: 'get married with /marry' },
  { kind: 'Group', name: 'Melody', colour: '#c77dff', needs: 'songs', goal: 25, how: 'get 25 songs with /song or /flac' },
  { kind: 'Group', name: 'Canvas', colour: '#06d6a0', needs: 'stickers', goal: 25, how: 'make 25 stickers with /sticker' },
  { kind: 'Group', name: 'Moon', colour: '#b8c0ff', needs: 'night', goal: 50, how: 'send 50 messages between 2 and 5 am' },

  { kind: 'Last', name: 'Genesis', colour: '#ffffff', needs: 'all', goal: 1, how: 'own every other stone' }
]
const LAST = STONES.at(-1)
/** The stones someone has that still exist. */
const held = have => STONES.filter(({ name }) => have[name])
/** With fewer bets than this, one lucky win would be enough for the top of the board. */
export const LEAST_BETS = 10
/** Counted so often that it's only written down now and then. */
const FREQUENT = new Set(['messages', 'night', 'commands'])

export const findStone = text => {
  const wanted = text.toLowerCase().replace(/\bstones?\b/g, '').replace(/[^a-z]/g, '')
  return wanted ? STONES.find(({ name }) => name.toLowerCase().replace(/[^a-z]/g, '') === wanted) ?? null : null
}

/** The same person, seen under one id first and under the other one later, or in several groups. */
function merge(player, other) {
  for (const [what, amount] of Object.entries(other.counts)) player.counts[what] = (player.counts[what] ?? 0) + amount
  Object.assign(player, { name: player.name || other.name, have: { ...other.have, ...player.have } })
  if (other.page) player.page ??= other.page
}

/** The counts that mean a game was won, and what that game is called. Wins at games that are gone, like act and whosaid, still count. */
export const WINS = {
  flagWins: 'flag', pokeGuessWins: 'whosthat', zoomWins: 'zoom', closestWins: 'closest', mathWins: 'math', scrambleWins: 'scramble', words: 'hangman',
  whoWins: 'whosaid', actWins: 'act', bombWins: 'bomb', imposterWins: 'imposter', tttWins: 'ttt', rouletteWins: 'roulette', crashWins: 'crash', drawWins: 'draw', surviveWins: 'survive', cardWins: 'cards', pokeWins: 'poke'
}

/**
 * Who has which stone, the same in every group. `lookUp(ids)` returns what someone has right now, and `earned(chat, name, stones)` is told
 * about new ones, all of them at once, with the group it happened in.
 */
export function createStones({ store, lookUp = () => ({}), earned = () => {}, today = () => '' }) {
  const players = openForEveryone(store)
  let changed = false

  const playerOf = ids => findPerson(players, ids, merge)
  for (const { ids } of [...players]) playerOf(ids)
  /** Only the people of one group, so nobody sees names from another one. Without a group it's everyone, for the global boards. */
  const among = people => people ? players.filter(({ ids }) => people.some(each => each.some(id => ids.includes(id)))) : players
  function open(ids, name) {
    let player = playerOf(ids)
    if (!player) players.push(player = { ids: [], name: '', counts: {}, have: {} })
    player.ids = [...new Set([...player.ids, ...ids])]
    if (name) player.name = name
    return player
  }
  const amounts = ids => {
    const counts = { ...playerOf(ids)?.counts }, won = Object.keys(WINS).map(what => counts[what] ?? 0)
    return { ...counts, gameWins: won.reduce((all, count) => all + count, 0), gamesWon: won.filter(Boolean).length, ...lookUp(ids) }
  }
  const others = STONES.length - 1

  /** Hands out whatever someone has earned by now. A stone once given is never taken back, even when the coins are gone. */
  function check(chat, ids, name) {
    const now = amounts(ids)
    const reached = STONES.filter(stone => stone !== LAST && (now[stone.needs] ?? 0) >= stone.goal)
    if (!reached.length) return []
    const player = open(ids, name), fresh = reached.filter(stone => !player.have[stone.name])
    for (const stone of fresh) player.have[stone.name] = today() || 'yes'
    if (!player.have[LAST.name] && held(player.have).length >= others) { player.have[LAST.name] = today() || 'yes'; fresh.push(LAST) }
    if (fresh.length) { store.save(); earned(chat, player.name || name, fresh, player.ids) }
    return fresh
  }

  return {
    check,
    /** The code in the address of someone's page on the web, made the first time it's asked for. It can't be guessed and says nothing about them. */
    pageOf(ids, name) {
      const player = open(ids, name)
      if (!player.page) { player.page = randomBytes(9).toString('base64url'); store.save() }
      return player.page
    },
    /** Everyone who has a page. */
    paged: () => players.filter(({ page }) => page).map(({ page, ids, name }) => ({ page, ids, name })),
    /** Everyone the bot has counted anything about, with how many stones they have. */
    everyone: () => players.map(({ name, ids, counts, have }) => ({ name: name || 'someone', ids, counts, owned: Object.keys(have).length })),
    /** Everything counted about someone so far. */
    countsOf: ids => ({ ...playerOf(ids)?.counts }),
    /** Counts something that just happened. */
    mark(chat, ids, name, what, amount = 1) {
      if (!ids?.length) return []
      const player = open(ids, name), before = player.counts[what] ?? 0, after = before + amount
      player.counts[what] = after
      if (!FREQUENT.has(what)) { store.save(); return check(chat, ids, name) }
      changed = true
      return STONES.some(({ needs, goal }) => needs === what && before < goal && after >= goal) ? check(chat, ids, name) : []
    },
    /** All stones, with whether someone has them and how far they are. */
    of(ids) {
      const player = playerOf(ids), now = amounts(ids), have = player?.have ?? {}
      now.all = held(have).filter(stone => stone !== LAST).length
      return STONES.map(stone => ({ ...stone, has: Boolean(have[stone.name]), at: Math.min(now[stone.needs] ?? 0, stone === LAST ? others : stone.goal), goal: stone === LAST ? others : stone.goal }))
    },
    /** The last few stones someone got, newest first, with the day they got each one. */
    recent(ids, count = 3) {
      const have = Object.entries(playerOf(ids)?.have ?? {}).map(([name, day], at) => ({ name, day: /^\d{4}-\d\d-\d\d$/.test(day) ? day : '', at }))
      return have.sort((a, b) => b.day.localeCompare(a.day) || b.at - a.at).slice(0, count)
        .map(({ name, day }) => ({ ...STONES.find(stone => stone.name === name), index: STONES.findIndex(stone => stone.name === name), day })).filter(({ kind }) => kind)
    },
    /** The name someone was last seen with, or nothing. */
    nameOf: ids => playerOf(ids)?.name ?? '',
    /** Who has the most of something that's counted, like messages, among everyone. */
    countRanking(what, limit = 10) {
      return players.map(({ name, ids, counts }) => ({ name: name || 'someone', ids, count: counts[what] ?? 0 }))
        .filter(({ count }) => count).sort((a, b) => b.count - a.count).slice(0, limit)
    },
    /** Who wins the biggest part of their bets, in /bet and /match, among everyone who made enough of them. */
    betRanking(limit = 10) {
      return players.map(({ name, ids, counts }) => ({ name: name || 'someone', ids, won: counts.betsWon ?? 0, made: (counts.betsWon ?? 0) + (counts.betsLost ?? 0) }))
        .filter(({ made }) => made >= LEAST_BETS).sort((a, b) => b.won / b.made - a.won / a.made || b.made - a.made).slice(0, limit)
    },
    /** Who won one game most often, among the people of one group, or among everyone without one. */
    gameRanking(people, game, limit = 10) {
      const counted = Object.keys(WINS).find(what => WINS[what] === game)
      return among(people).map(({ name, ids, counts }) => ({ name: name || 'someone', ids, count: counts[counted] ?? 0 }))
        .filter(({ count }) => count).sort((a, b) => b.count - a.count).slice(0, limit)
    },
    owners: (name, people) => among(people).filter(({ have }) => have[name]).map(player => player.name || 'someone'),
    ranking: people => among(people).map(({ name, ids, have }) => ({ name: name || 'someone', ids, count: held(have).length })).filter(({ count }) => count).sort((a, b) => b.count - a.count),
    /** Overall game-win leaderboard across flag races, hangman, bomb, cards, poke and the rest. */
    winsRanking(people, limit = 10) {
      return among(people).map(({ name, ids, counts = {} }) => {
        const games = {}
        let total = 0
        for (const [key, label] of Object.entries(WINS)) {
          const n = counts[key] ?? 0
          if (n > 0) { games[label] = n; total += n }
        }
        return { name: name || 'someone', ids, total, games }
      }).filter(({ total }) => total > 0).sort((a, b) => b.total - a.total).slice(0, limit)
    },
    /** What everyone in every group did together, the ids of whoever did more than write messages, and how often commands must have run for that. No names. */
    totals() {
      const counts = {}, active = [], ran = {}
      for (const { ids, counts: own } of players) {
        for (const [what, amount] of Object.entries(own)) counts[what] = (counts[what] ?? 0) + amount
        // Everyone in a race counts it, so whoever played the most says how often it ran at least. /bomb can also start without its command.
        for (const [what, amount] of Object.entries(own)) if (what.startsWith('played:') && what !== 'played:bomb') ran[what.slice(7)] = Math.max(ran[what.slice(7)] ?? 0, amount)
        if (Object.keys(own).some(what => what !== 'messages')) active.push(ids)
      }
      const sum = (...names) => names.reduce((all, what) => all + (counts[what] ?? 0), 0)
      return { claims: sum('claims'), active, ran: { ...ran, bet: sum('betsWon', 'betsLost'), rob: sum('robberies', 'robFails'), quote: sum('quotes') } }
    },
    save() { if (changed) { store.save(); changed = false } }
  }
}
