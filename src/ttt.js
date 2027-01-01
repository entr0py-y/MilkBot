import { randomInt } from 'node:crypto'
import sharp from 'sharp'
import { tag } from './fun.js'
import { labelSticker } from './label.js'
import { paths, shapeAll, widthOf } from './lettering.js'
import { inAnyFont, INK, inOneLine, loadFonts, SOFT } from './profile.js'
import { LINES } from './voice.js'

/** How long a challenge waits, and how long someone has for a move. */
export const ASK_MS = 60_000, MOVE_MS = 60_000
export const TTT_PRIZE = 450
/** A game someone walked away from only counts when it had really begun. */
const REAL_GAME = 4
const SIGNS = ['❌', '⭕']
const ROWS = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]]
const same = (ids, others) => ids.some(id => others.includes(id))
/** The three squares that won, or nothing. Squares hold 0 for the first player, 1 for the second and null for nobody. */
export const lineOf = cells => ROWS.find(([a, b, c]) => cells[a] !== null && cells[a] === cells[b] && cells[a] === cells[c]) ?? null

const SIZE = 512, LEFT = 76, TOP = 34, CELL = 120
const COLOURS = ['#e8407f', '#2f7fc4']
const middleOf = at => [LEFT + (at % 3) * CELL + CELL / 2, TOP + Math.floor(at / 3) * CELL + CELL / 2]
const marks = [
  size => `<path d="M${-size} ${-size}L${size} ${size}M${size} ${-size}L${-size} ${size}"/>`,
  size => `<circle r="${size * 1.08}"/>`
]
const drawMark = (player, x, y, size, width) => `<g transform="translate(${x} ${y})" fill="none" stroke="${COLOURS[player]}" stroke-width="${width}" stroke-linecap="round">${marks[player](size)}</g>`
const GRID = [1, 2].map(n => `M${LEFT + n * CELL} ${TOP + 8}v${3 * CELL - 16}M${LEFT + 8} ${TOP + n * CELL}h${3 * CELL - 16}`).join('')

/**
 * The board as a sticker: a sheet of paper with nothing around it, and one line below the squares, because stickers have no text of their own.
 * `turn` is whose move it is, or null when it's over, and `line` are the three squares that won.
 */
export async function renderTtt({ cells, names, turn = null, line = null }) {
  const { bold: [bold] } = loadFonts()
  const squares = cells.map((player, at) => {
    const [x, y] = middleOf(at)
    if (player !== null) return drawMark(player, x, y, 31, 16)
    if (turn === null) return ''
    const number = shapeAll(String(at + 1), bold)
    return `<g opacity="0.5">${paths(number, x - widthOf(number, 48) / 2, y + 17, 48, SOFT)}</g>`
  }).join('')
  const [from, to] = line ? [middleOf(line[0]), middleOf(line[2])] : []
  const reach = line && Math.hypot(to[0] - from[0], to[1] - from[1]), over = line && [(to[0] - from[0]) / reach * 44, (to[1] - from[1]) / reach * 44]
  const strike = line ? `<path d="M${from[0] - over[0]} ${from[1] - over[1]}L${to[0] + over[0]} ${to[1] + over[1]}" stroke="${INK}" stroke-width="11" stroke-linecap="round" stroke-opacity="0.85"/>` : ''
  // Whose move it is, or who won, with their sign in front.
  const player = line ? cells[line[0]] : turn, ends = player === null ? shapeAll('draw', bold) : line ? shapeAll('wins', bold) : null
  const size = 46, spare = ends && player !== null ? widthOf(ends, size) + 14 : 0
  const name = player === null ? null : inOneLine(names[player], size, 330 - spare) ?? inAnyFont('someone')
  const wide = player === null ? widthOf(ends, size) : 52 + widthOf(name, size) + spare, start = (SIZE - wide) / 2, base = 463
  const words = player === null ? paths(ends, start, base, size, INK)
    : `${drawMark(player, start + 18, base - 16, 14, 9)}${paths(name, start + 52, base, size, INK)}${ends ? paths(ends, start + wide - spare + 14, base, size, INK) : ''}`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}">
<rect x="26" y="14" width="460" height="488" rx="22" fill="${INK}" fill-opacity="0.28"/>
<rect x="26" y="8" width="460" height="488" rx="22" fill="#fffdfb"/>
<path d="${GRID}" fill="none" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>
${squares}${strike}${words}</svg>`
  return labelSticker(await sharp(Buffer.from(svg)).webp({ quality: 90 }).toBuffer())
}

/** The board in letters, for when it can't be drawn. */
const inText = cells => [0, 3, 6].map(row => cells.slice(row, row + 3).map((player, at) => player === null ? `${row + at + 1}\uFE0F\u20E3` : SIGNS[player]).join('')).join('\n')

/**
 * Tic tac toe between two people in a group. One asks, the other one reacts, and then they text the number of a square.
 * `say(chat, content)` sends something and returns the sent message, or changes an earlier one with `edit: key`, and `pay(chat, ids, amount)` returns how many coins someone really got.
 */
export function createTtt({ say, draw = renderTtt, pay, mark = () => {}, beat = () => {}, random = randomInt, later = setTimeout }) {
  const games = new Map()
  /** Does something later, unless something else happened in the game by then. */
  const after = (chat, game, ms, act) => {
    const step = game.step
    later(() => { if (games.get(chat) === game && game.step === step) act() }, ms)?.unref?.()
  }
  const about = players => players.map(({ ids }) => ids[0])

  /** Sends the board. Always the squares as they are now, because the next move may be there before this one is drawn. */
  async function show(chat, game, people, { turn = null, line = null } = {}) {
    const cells = [...game.cells], mentions = about(people)
    const sticker = await Promise.resolve(draw({ cells, names: game.players.map(({ name }) => name), turn, line })).catch(error => { console.error('Could not draw a board:', error.message); return null })
    return say(chat, sticker ? { sticker, mentions } : { text: `${inText(cells)}${turn === null ? '' : `\n\n${SIGNS[turn]} ${tag(mentions[0])}`}`, mentions })
  }

  /** Someone's move. The sticker says whose it is, and their time only starts once they can see it. */
  async function ask(chat, game) {
    const { step, turn } = game, player = game.players[turn], count = game.cells.filter(cell => cell !== null).length
    if (!count) await say(chat, { text: LINES.tttStart(SIGNS[0], tag(player.ids[0]), MOVE_MS / 1000), mentions: about([player]) })
    if (games.get(chat) !== game || game.step !== step) return
    await show(chat, game, [player], { turn })
    if (game.step === step) after(chat, game, MOVE_MS, () => {
      const winner = game.players[1 - turn], isReal = count >= REAL_GAME
      games.delete(chat)
      say(chat, { text: LINES.tttLeft(tag(player.ids[0]), tag(winner.ids[0]), isReal ? won(chat, game, winner) : null), mentions: about([player, winner]) })
    })
  }

  /** Two friends could play this all day for a win every 20 seconds, so only the ones that pay count for the boards. Returns the coins. */
  function won(chat, game, winner) {
    const coins = pay(chat, winner.ids, TTT_PRIZE)
    beat(chat, 'tic tac toe', [winner], game.players.filter(player => player !== winner))
    if (coins) {
      for (const player of game.players) mark(chat, player.ids, player.name, 'played:ttt')
      mark(chat, winner.ids, winner.name, 'tttWins')
      mark(chat, winner.ids, winner.name, 'won:ttt')
    }
    return coins
  }

  function start(chat, game, opponent) {
    const players = [game.from, opponent]
    // Going first is worth a lot here.
    Object.assign(game, { stage: 'play', step: game.step + 1, players: random(2) ? players : players.reverse(), cells: Array(9).fill(null), turn: 0 })
    ask(chat, game)
    // The message they reacted to says who's in, like in the other games.
    game.post?.then(sent => sent?.key && say(chat, { text: LINES.tttIn([game.from.name, opponent.name]), edit: sent.key })).catch(error => console.error('Could not change a message:', error.message))
  }
  const clean = name => (name ?? '').replace(/[*_~`]/g, '').trim() || 'someone'
  /** Whether someone may take a challenge: the one who was asked, or anyone else when nobody was. */
  const mayTake = (game, ids) => !same(game.from.ids, ids) && (!game.to || same(game.to, ids))

  return {
    isOn: chat => games.has(chat),
    isStarter: (chat, ids) => { const game = games.get(chat); return Boolean(game) && (same(game.from.ids, ids) || Boolean(game.players?.some(player => same(player.ids, ids)))) },
    stop: chat => games.delete(chat),
    /** Asks one person, or everyone when `to` is null. */
    challenge(chat, ids, name, to = null) {
      const game = { stage: 'asked', step: 0, from: { ids, name: clean(name) }, to, messageId: null }
      games.set(chat, game)
      game.post = Promise.resolve(say(chat, { text: LINES.tttAsk(clean(name), to && tag(to[0]), ASK_MS / 1000), ...(to && { mentions: [to[0]] }) }))
      game.post.then(sent => {
        game.messageId = sent?.key?.id ?? null
        if (!game.messageId && games.get(chat) === game && game.stage === 'asked') games.delete(chat)
      })
      after(chat, game, ASK_MS, () => { games.delete(chat); say(chat, { text: LINES.tttNobody(game.from.name) }) })
    },
    reacted(chat, ids, name, messageId, emoji) {
      const game = games.get(chat)
      if (game?.stage !== 'asked' || !game.messageId || messageId !== game.messageId || !emoji || !mayTake(game, ids)) return false
      start(chat, game, { ids, name: clean(name) })
      return true
    },
    /** "/ttt yes". Returns whether there was something to say yes to. */
    accept(chat, ids, name) {
      const game = games.get(chat)
      if (game?.stage !== 'asked' || !mayTake(game, ids)) return false
      start(chat, game, { ids, name: clean(name) })
      return true
    },
    /** "/ttt no", from the one who was asked. */
    refuse(chat, ids) {
      const game = games.get(chat)
      return game?.stage === 'asked' && Boolean(game.to) && same(game.to, ids) ? games.delete(chat) : false
    },
    /** Whether a plain message is a move: one number from whoever's turn it is. */
    isMove(chat, ids, text) {
      const game = games.get(chat)
      return game?.stage === 'play' && /^\s*[1-9]\s*$/.test(text) && same(game.players[game.turn].ids, ids)
    },
    /** Plays a move. Returns an emoji to react with when the square is taken, and otherwise nothing, because the board says it all. */
    move(chat, ids, text) {
      if (!this.isMove(chat, ids, text)) return null
      const game = games.get(chat), at = Number(text) - 1, { players, cells, turn } = game
      if (cells[at] !== null) return '❌'
      cells[at] = turn
      game.step++
      const line = lineOf(cells), isFull = !cells.includes(null)
      if (line || isFull) {
        games.delete(chat)
        const text = line ? LINES.tttWon(tag(players[turn].ids[0]), won(chat, game, players[turn])) : LINES.tttDraw
        show(chat, game, [], { line }).then(() => say(chat, { text, ...(line && { mentions: about([players[turn]]) }) }))
        return null
      }
      game.turn = 1 - turn
      ask(chat, game)
      return null
    }
  }
}
