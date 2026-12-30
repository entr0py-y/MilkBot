import { randomInt } from 'node:crypto'
import path from 'node:path'
import sharp from 'sharp'
import { pictured } from './board.js'
import { tag } from './fun.js'
import { paths, shapeAll, widthOf } from './lettering.js'
import { DEFS, inAnyFont, INK, inOneLine, loadFonts, SOFT, tape } from './profile.js'
import { LINES } from './voice.js'

/** How long a challenge waits, and how long someone has for a move. */
export const ASK_MS = 60_000, MOVE_MS = 60_000
export const TTT_PRIZE = 30
/** A game someone walked away from only counts when it had really begun. */
const REAL_GAME = 4
const SIGNS = ['❌', '⭕']
const ROWS = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]]
const same = (ids, others) => ids.some(id => others.includes(id))
/** The three squares that won, or nothing. Squares hold 0 for the first player, 1 for the second and null for nobody. */
export const lineOf = cells => ROWS.find(([a, b, c]) => cells[a] !== null && cells[a] === cells[b] && cells[a] === cells[c]) ?? null

const WIDTH = 900, HEIGHT = 1040, LEFT = 150, TOP = 130, CELL = 200
const COLOURS = ['#e8407f', '#2f7fc4']
const middleOf = at => [LEFT + (at % 3) * CELL + CELL / 2, TOP + Math.floor(at / 3) * CELL + CELL / 2]
const svg = body => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}">${DEFS}${body}</svg>`)
const marks = [
  size => `<path d="M${-size} ${-size}L${size} ${size}M${size} ${-size}L${-size} ${size}"/>`,
  size => `<circle r="${size * 1.08}"/>`
]
const drawMark = (player, x, y, size, width) => `<g transform="translate(${x} ${y})" fill="none" stroke="${COLOURS[player]}" stroke-width="${width}" stroke-linecap="round">${marks[player](size)}</g>`

let empty
/** The cloth, the taped paper and the lines. They never change, so they're only drawn once. */
const emptyBoard = () => {
  empty ??= (async () => {
    const cloth = await sharp(path.join(import.meta.dirname, 'cloth-pink.webp')).extract({ left: 0, top: 0, width: 1080, height: 820 }).toBuffer()
    const lines = [1, 2].map(n => `M${LEFT + n * CELL} ${TOP + 14}v${3 * CELL - 28}M${LEFT + 14} ${TOP + n * CELL}h${3 * CELL - 28}`).join('')
    return sharp(cloth).resize(WIDTH, HEIGHT, { fit: 'cover' }).composite([{ input: svg(`
<rect x="${LEFT - 52}" y="${TOP - 36}" width="${3 * CELL + 104}" height="${3 * CELL + 96}" fill="${INK}" fill-opacity="0.4" filter="url(#soft)"/>
<rect x="${LEFT - 60}" y="${TOP - 60}" width="${3 * CELL + 120}" height="${3 * CELL + 110}" rx="4" fill="#fffdfb"/>
<path d="${lines}" fill="none" stroke="${INK}" stroke-width="9" stroke-linecap="round"/>
${tape(WIDTH / 2, TOP - 60, '#8fd3ff', 1.1)}`) }]).png({ compressionLevel: 1 }).toBuffer()
  })()
  empty.catch(() => { empty = null })
  return empty
}

/** The board as a picture. `turn` is whose move it is, or null when it's over, and `line` are the three squares that won. */
export async function renderTtt({ cells, names, turn = null, line = null }) {
  const { bold: [bold] } = loadFonts()
  const squares = cells.map((player, at) => {
    const [x, y] = middleOf(at)
    if (player !== null) return drawMark(player, x, y, 50, 24)
    if (turn === null) return ''
    const number = shapeAll(String(at + 1), bold)
    return `<g opacity="0.45">${paths(number, x - widthOf(number, 62) / 2, y + 22, 62, SOFT)}</g>`
  }).join('')
  const [from, to] = line ? [middleOf(line[0]), middleOf(line[2])] : []
  const reach = line && Math.hypot(to[0] - from[0], to[1] - from[1]), over = line && [(to[0] - from[0]) / reach * 72, (to[1] - from[1]) / reach * 72]
  const strike = line ? `<path d="M${from[0] - over[0]} ${from[1] - over[1]}L${to[0] + over[0]} ${to[1] + over[1]}" stroke="${INK}" stroke-width="16" stroke-linecap="round" stroke-opacity="0.85"/>` : ''
  // Whose move it is, or who won, is on white paper. The other one steps back.
  const shown = line ? cells[line[0]] : turn, wide = 372, top = 868
  const players = names.map((name, at) => {
    const x = at ? WIDTH - 64 - wide : 64, isUp = shown === null || shown === at
    const who = inOneLine(name, 44, wide - 130) ?? inAnyFont('someone')
    return `<g opacity="${isUp ? 1 : 0.55}">${isUp ? `<rect x="${x + 4}" y="${top + 12}" width="${wide - 8}" height="100" rx="4" fill="${INK}" fill-opacity="0.35" filter="url(#soft)"/>` : ''}
<rect x="${x}" y="${top}" width="${wide}" height="100" rx="4" fill="#fffdfb"/>${drawMark(at, x + 54, top + 50, 19, 11)}${paths(who, x + 104, top + 66, 44, INK)}</g>`
  }).join('')
  return sharp(await emptyBoard()).composite([{ input: svg(`${squares}${strike}${players}`) }]).jpeg({ quality: 86 }).toBuffer()
}

/** The board in letters, for when it can't be drawn. */
const inText = cells => [0, 3, 6].map(row => cells.slice(row, row + 3).map((player, at) => player === null ? `${row + at + 1}\uFE0F\u20E3` : SIGNS[player]).join('')).join('\n')

/**
 * Tic tac toe between two people in a group. One asks, the other one reacts, and then they text the number of a square.
 * `say(chat, content)` sends something and returns the sent message, and `pay(chat, ids, amount)` returns how many coins someone really got.
 */
export function createTtt({ say, draw = renderTtt, pay, mark = () => {}, random = randomInt, later = setTimeout }) {
  const games = new Map()
  /** Does something later, unless something else happened in the game by then. */
  const after = (chat, game, ms, act) => {
    const step = game.step
    later(() => { if (games.get(chat) === game && game.step === step) act() }, ms)?.unref?.()
  }
  const about = players => players.map(({ ids }) => ids[0])

  /** Sends the board. Always whole, because the next move may be there before this one is drawn. */
  async function show(chat, game, text, people, { turn = null, line = null } = {}) {
    const cells = [...game.cells], message = await pictured({ text, mentions: about(people) }, draw, { cells, names: game.players.map(({ name }) => name), turn, line })
    return say(chat, message.image ? message : { ...message, text: `${inText(cells)}\n\n${text}` })
  }

  /** Someone's move. Their time only starts once they can see the board. */
  async function ask(chat, game) {
    const { step, turn } = game, player = game.players[turn], count = game.cells.filter(cell => cell !== null).length
    await show(chat, game, LINES.tttTurn(SIGNS[turn], tag(player.ids[0]), MOVE_MS / 1000, !count), [player], { turn })
    if (game.step === step) after(chat, game, MOVE_MS, () => {
      const winner = game.players[1 - turn], isReal = count >= REAL_GAME
      games.delete(chat)
      say(chat, { text: LINES.tttLeft(tag(player.ids[0]), tag(winner.ids[0]), isReal ? won(chat, game, winner) : null), mentions: about([player, winner]) })
    })
  }

  /** Two friends could play this all day for a win every 20 seconds, so only the ones that pay count for the boards. Returns the coins. */
  function won(chat, game, winner) {
    const coins = pay(chat, winner.ids, TTT_PRIZE)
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
      Promise.resolve(say(chat, { text: LINES.tttAsk(clean(name), to && tag(to[0]), ASK_MS / 1000), ...(to && { mentions: [to[0]] }) })).then(sent => {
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
        if (line) show(chat, game, LINES.tttWon(tag(players[turn].ids[0]), won(chat, game, players[turn])), [players[turn]], { line })
        else show(chat, game, LINES.tttDraw, [])
        return null
      }
      game.turn = 1 - turn
      ask(chat, game)
      return null
    }
  }
}
