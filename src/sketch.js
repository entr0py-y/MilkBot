import { createHmac, randomBytes, randomInt } from 'node:crypto'
import path from 'node:path'
import sharp from 'sharp'
import { pictured } from './board.js'
import { ALSO_DRAWN, DRAWINGS } from './content.js'
import { tag } from './fun.js'
import { COLOURS, PAPER, pathOf, WIDTHS } from './ink.js'
import { DEFS, INK, tape, WIDTH } from './profile.js'
import { hintFor, prizesFor } from './race.js'
import { LINES } from './voice.js'

const LOBBY_MS = 60_000
/** How long people who never wrote to the bot have to do that. */
const READY_MS = 60_000
export const DRAW_MS = 90_000
/** The links go out one after the other. */
const PER_LINK_MS = 2000
/** For the last ones on their way when the time is up. */
const GRACE_MS = 5000
const POLL_MS = 5000
export const GUESS_MS = 45_000
export const HINT_MS = 22_000
const GAP_MS = 3500
export const LEAST = 2, MOST = 8
const CHOICES = 3
/** For the first right answer, before and after the hint, and for whoever drew it. */
export const EARLY = 3, LATE = 2, DRAWN = 2
/** What the prizes are worth, in rounds of a race. */
const LIKE_ROUNDS = 10
/** How many of the words have to come up in a group before one may come again. */
const REST = 0.7

const same = (ids, others) => ids.some(id => others.includes(id))
const clean = name => (name ?? '').replace(/[*_~`]/g, '').trim() || 'someone'
const simple = text => text.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
const isWord = (said, word) => [word, ...ALSO_DRAWN[word] ?? []].some(right => { const [a, b] = [simple(said), simple(right)]; return a === b || a === `${b}s` || `${a}s` === b })
/** One letter wrong, missing or too many. */
function isClose(said, word) {
  const [a, b] = [simple(said), simple(word)].sort((one, other) => one.length - other.length)
  if (a.length < 4 || b.length - a.length > 1 || a === b) return false
  let at = 0
  while (at < a.length && a[at] === b[at]) at++
  return a.length === b.length ? a.slice(at + 1) === b.slice(at + 1) : a.slice(at) === b.slice(at + 1)
}
const blanks = word => word.replace(/\S/g, '_').split('').join(' ')

/** The strokes that make sense. They come from a page anyone with a link can change. */
export function readStrokes(strokes) {
  if (!Array.isArray(strokes)) return []
  return strokes.slice(0, 2000).filter(stroke => COLOURS[stroke?.c] && WIDTHS[stroke.w] && Array.isArray(stroke.p) && stroke.p.length >= 2 && stroke.p.length % 2 === 0 && stroke.p.every(n => Number.isFinite(n) && n >= -100 && n <= PAPER + 100))
    .map(({ c, w, p }) => ({ c: Number(c), w: Number(w), p }))
}

/** A drawing on a taped sheet of paper. */
export async function renderDrawing(strokes) {
  const side = 940, left = (WIDTH - side) / 2, top = 84, full = top + side + 70
  const lines = strokes.map(({ c, w, p }) => `<path d="${pathOf(p)}" stroke="${COLOURS[c]}" stroke-width="${WIDTHS[w]}"/>`).join('\n')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${full}">
${DEFS}
<clipPath id="sheet"><rect width="${PAPER}" height="${PAPER}"/></clipPath>
<rect x="${left + 8}" y="${top + 20}" width="${side - 16}" height="${side - 8}" fill="${INK}" fill-opacity="0.4" filter="url(#soft)"/>
<g transform="translate(${left} ${top}) scale(${side / PAPER})"><rect width="${PAPER}" height="${PAPER}" fill="#fff"/><g clip-path="url(#sheet)" fill="none" stroke-linecap="round" stroke-linejoin="round">${lines}</g></g>
${tape(WIDTH / 2, top, '#ff9cc4', 1.1)}
</svg>`
  const cloth = await sharp(path.join(import.meta.dirname, 'cloth-pink.webp')).extract({ left: 0, top: 0, width: WIDTH, height: 820 }).toBuffer()
  return sharp(cloth).resize(WIDTH, full, { fit: 'cover' }).composite([{ input: Buffer.from(svg) }]).jpeg({ quality: 88 }).toBuffer()
}

/** The bot's side of the drawing page. The words are in the link itself, behind a # where no server sees them, and signed so nobody can make up a link. */
export function createDrawPage({ url = '', token = '', post }) {
  const isOn = Boolean(url && token)
  return {
    isOn,
    link({ id, words, until }) {
      const text = Buffer.from(JSON.stringify({ i: id, w: words, u: until })).toString('base64url')
      return `${new URL('/draw', url).href}#${text}.${createHmac('sha256', token).update(`draw ${text}`).digest('base64url')}`
    },
    /** What's there by now, by id: { strokes, pick, done }. */
    async collect(ids) { return (await post(new URL('/api/drawings', url).href, token, { ids })).drawings ?? {} }
  }
}

/**
 * Everyone draws a word of their own on a web page, all at the same time. Then the drawings come into the group one by one, and the others guess.
 * `page` makes the links and collects the drawings. `dm(ids, text)` returns nothing when it didn't arrive, and `knows(ids)` is whether someone ever wrote to
 * the bot in private: it never writes first. `say(chat, content)` sends something and returns the sent message, or changes an earlier one with `edit: key`.
 */
export function createSketch({ store = { data: {}, save() {} }, page, say, dm, knows = () => true, link = () => '', draw, render = renderDrawing, pay, mark = () => {}, beat = () => {}, random = randomInt, later = setTimeout, now = Date.now }) {
  const games = new Map(), used = store.data.used ??= {}
  const after = (chat, game, ms, act) => {
    const step = game.step
    later(() => { if (games.get(chat) === game && game.step === step) act() }, ms)?.unref?.()
  }
  const enter = (game, stage) => { game.stage = stage; return ++game.step }
  const isOn = (chat, game, step) => games.get(chat) === game && game.step === step
  const tell = async (chat, text, about = []) => { try { return await say(chat, { text, ...(about.length && { mentions: about.map(({ ids }) => ids[0]) }) }) } catch (error) { console.error('Could not post in /draw:', error.message); return null } }
  const cancel = (chat, line) => { games.delete(chat); tell(chat, line) }
  const poster = game => LINES.sketchLobby({ names: game.players.map(({ name }) => name), seconds: LOBBY_MS / 1000, least: LEAST, most: MOST, open: game.stage === 'lobby' })
  const repaint = (chat, game) => game.post?.then(sent => sent?.key && say(chat, { text: poster(game), edit: sent.key })).catch(error => console.error('Could not change a message:', error.message))

  function gather(chat, game) {
    if (game.players.length < LEAST) return cancel(chat, LINES.sketchFew(LEAST))
    enter(game, 'ready')
    repaint(chat, game)
    for (const player of game.players) player.ready = knows(player.ids)
    const missing = game.players.filter(({ ready }) => !ready)
    if (!missing.length) return deal(chat, game)
    tell(chat, LINES.sketchWrite(missing.map(({ ids }) => tag(ids[0])), READY_MS / 1000, link()), missing)
    // Without a link they can still guess.
    after(chat, game, READY_MS, () => deal(chat, game))
  }

  function pickWords(chat, count) {
    const recent = used[chat] ?? [], fresh = DRAWINGS.filter(word => !recent.includes(word)), picked = []
    while (picked.length < count) picked.push(...fresh.splice(random(fresh.length), 1))
    used[chat] = [...recent, ...picked].slice(-Math.floor(DRAWINGS.length * REST))
    store.save()
    return picked
  }

  async function deal(chat, game) {
    const step = enter(game, 'draw'), artists = game.players.filter(({ ready }) => ready), words = pickWords(chat, artists.length * CHOICES)
    if (!artists.length) return cancel(chat, LINES.sketchNoDm)
    game.until = now() + DRAW_MS + PER_LINK_MS * artists.length
    await tell(chat, LINES.sketchDraw(DRAW_MS / 1000))
    if (!isOn(chat, game, step)) return
    await Promise.all(artists.map(async (player, at) => {
      const id = randomBytes(18).toString('base64url'), choices = words.slice(at * CHOICES, (at + 1) * CHOICES)
      const sent = await Promise.resolve(dm(player.ids, LINES.sketchLink(page.link({ id, words: choices, until: game.until })))).catch(() => null)
      if (sent) Object.assign(player, { id, choices })
    }))
    if (!isOn(chat, game, step)) return
    if (!game.players.some(({ id }) => id)) return cancel(chat, LINES.sketchNoDm)
    wait(chat, game)
  }

  /** Looks what's there, until everyone is done or the time is up. */
  function wait(chat, game) {
    const left = game.until + GRACE_MS - now()
    after(chat, game, Math.max(0, Math.min(POLL_MS, left)), async () => {
      const { step } = game, isLast = now() >= game.until + GRACE_MS, artists = game.players.filter(({ id }) => id)
      try {
        const found = await page.collect(artists.map(({ id }) => id))
        for (const player of artists) if (found[player.id]) player.drawing = found[player.id]
        game.failed = 0
      } catch (error) {
        console.error('Could not get the drawings:', error.message)
        game.failed = (game.failed ?? 0) + 1
      }
      if (!isOn(chat, game, step)) return
      // At the end it tries a few more times, and then takes what it has.
      if (!artists.every(({ drawing }) => drawing?.done) && (!isLast || (game.failed > 0 && game.failed < 4))) return wait(chat, game)
      show(chat, game)
    })
  }

  function show(chat, game) {
    enter(game, 'show')
    game.queue = game.players.flatMap(player => {
      const strokes = readStrokes(player.drawing?.strokes), word = player.choices?.[player.drawing?.pick]
      return strokes.length && word ? [{ artist: player, strokes, word }] : []
    })
    if (!game.queue.length) return cancel(chat, game.failed ? LINES.sketchBroken : LINES.sketchBlank)
    for (let at = game.queue.length - 1; at > 0; at--) { const to = random(at + 1), { queue } = game; [queue[at], queue[to]] = [queue[to], queue[at]] }
    game.at = -1
    next(chat, game)
  }

  async function next(chat, game) {
    const step = enter(game, 'show')
    game.now = null
    const round = game.queue[++game.at]
    if (!round) return finish(chat, game)
    const about = { artist: round.artist.name, blanks: blanks(round.word), number: game.at + 1, total: game.queue.length, seconds: GUESS_MS / 1000 }
    const sent = await Promise.resolve(render(round.strokes)).then(image => say(chat, { image, caption: LINES.sketchShow(about) })).catch(error => { console.error('Could not show a drawing:', error.message); return null })
    if (!isOn(chat, game, step)) return
    if (!sent) return next(chat, game)
    // Nobody can guess what they can't see yet.
    game.now = { ...round, isHinted: false }
    after(chat, game, HINT_MS, () => { game.now.isHinted = true; tell(chat, LINES.sketchHint(hintFor(round.word))) })
    after(chat, game, GUESS_MS, () => over(chat, game, LINES.sketchLate(round.word)))
  }
  function over(chat, game, text) {
    game.now = null
    enter(game, 'show')
    tell(chat, text)
    after(chat, game, GAP_MS, () => next(chat, game))
  }

  async function finish(chat, game) {
    games.delete(chat)
    const ranked = [...game.players].sort((a, b) => b.score - a.score || a.lastAt - b.lastAt), { prizes, tookPart } = prizesFor(ranked.length, LIKE_ROUNDS)
    const rows = ranked.map((player, at) => ({ ids: player.ids, name: player.name, score: player.score, paid: player.score ? pay(chat, player.ids, prizes[at] ?? tookPart) : 0 })), [first] = rows
    for (const { ids, name } of rows) mark(chat, ids, name, 'played:draw')
    if (first.score) for (const what of ['drawWins', 'won:draw']) mark(chat, first.ids, first.name, what)
    const text = LINES.raceDone(LINES.sketchTitle, rows)
    const board = first.score && draw ? { title: 'best artist', ids: first.ids, rows: rows.map(({ name, score, paid }) => ({ name, value: score, note: paid ? `+${paid} coins` : score ? 'for fun' : '' })) } : null
    await (board ? pictured({ text }, draw, board).then(content => say(chat, content)).catch(() => tell(chat, text)) : tell(chat, text))
    if (first.score) beat(chat, 'draw', [first], rows.slice(1))
  }
  const playerOf = (game, ids) => game?.players.find(player => same(player.ids, ids))

  return {
    isOn: chat => games.has(chat),
    isLobby: chat => games.get(chat)?.stage === 'lobby',
    isStarter: (chat, ids) => Boolean(games.get(chat)) && same(games.get(chat).starter, ids),
    isReady: () => page.isOn,
    stop: chat => games.delete(chat),
    /** Opens a game people join with a reaction. Whoever opens it is in. */
    open(chat, ids, name) {
      const game = { stage: 'lobby', step: 0, starter: ids, messageId: null, points: 0, players: [] }
      game.players.push({ ids, name: clean(name), score: 0, lastAt: 0 })
      games.set(chat, game)
      game.post = tell(chat, poster(game))
      game.post.then(sent => {
        game.messageId = sent?.key?.id ?? null
        // Nobody can react to a message that never arrived.
        if (!game.messageId && games.get(chat) === game) games.delete(chat)
      })
      after(chat, game, LOBBY_MS, () => gather(chat, game))
    },
    /** Starts without waiting for the rest of the minute. Returns whether there are enough people. */
    go(chat) {
      const game = games.get(chat)
      if (game?.stage !== 'lobby' || game.players.length < LEAST) return false
      gather(chat, game)
      return true
    },
    /** A reaction to the first message lets people in, and taking it back lets them out again. */
    reacted(chat, ids, name, messageId, emoji) {
      const game = games.get(chat)
      if (game?.stage !== 'lobby' || !game.messageId || messageId !== game.messageId || !ids.length) return false
      const at = game.players.findIndex(player => same(player.ids, ids))
      if (Boolean(emoji) === at >= 0) return true
      if (emoji) game.players.push({ ids, name: clean(name), score: 0, lastAt: 0 })
      else if (at > 0) game.players.splice(at, 1)
      else return true
      if (game.players.length === MOST) gather(chat, game)
      else repaint(chat, game)
      return true
    },
    /** What someone sends in private, while the bot waits for them to write first. Returns what to answer, or null when it's about something else. */
    heard(ids, text) {
      let isAwaited = false
      for (const [chat, game] of games) {
        const player = playerOf(game, ids)
        if (game.stage !== 'ready' || !player || player.ready) continue
        isAwaited = player.ready = true
        if (game.players.every(({ ready }) => ready)) deal(chat, game)
      }
      // A command still gets its own answer.
      return isAwaited && !/^\s*\//.test(text) ? LINES.sketchReady : null
    },
    /** Whether a plain message is about the drawing that's up: the word, almost the word, or the artist giving it away. Anything else is just talking. */
    isMove(chat, ids, text) {
      const game = games.get(chat), player = playerOf(game, ids)
      if (!game?.now || !player) return false
      return player === game.now.artist ? this.isSpoiled(chat, text) : isWord(text, game.now.word) || isClose(text, game.now.word)
    },
    /** Plays such a message. Returns the emoji to react with, or nothing when the answer comes in words. */
    move(chat, ids, text) {
      if (!this.isMove(chat, ids, text)) return null
      const game = games.get(chat), player = playerOf(game, ids), { word, artist, isHinted } = game.now
      if (player === artist) { over(chat, game, LINES.sketchGaveAway(artist.name, word)); return null }
      if (!isWord(text, word)) return '🔥'
      const points = isHinted ? LATE : EARLY
      player.score += points
      player.lastAt = ++game.points
      artist.score += DRAWN
      artist.lastAt = game.points
      over(chat, game, LINES.sketchRight({ name: player.name, word, points, artist: artist.name, drawn: DRAWN }))
      return null
    },
    /** Whether someone wants the bot to look at the drawing for them. */
    asksForHelp: (chat, text) => Boolean(games.get(chat)?.now) && /\b(?:draw\w*|pic\w*|photo|image|guess|answer|ans|word|hint|this|that|it|ye|yeh|isme|kya)\b/i.test(text),
    /** Whether a text gives the word away, or anything else that counts as right. */
    isSpoiled(chat, text) {
      const word = games.get(chat)?.now?.word
      return Boolean(word) && [word, ...ALSO_DRAWN[word] ?? []].some(right => new RegExp(`(?<![a-z])${right.replace(/ /g, '\\W*')}s?(?![a-z])`, 'i').test(text))
    }
  }
}
