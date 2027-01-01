import { randomInt } from 'node:crypto'
import { pictured } from './board.js'
import { DISASTERS } from './content.js'
import { tag } from './fun.js'
import { LINES } from './voice.js'

const LOBBY_MS = 60_000
export const PLAN_MS = 90_000
/** Whoever has no plan by then is told so. */
export const NUDGE_MS = 60_000
/** Long enough to read one before the next comes. */
export const GAP_MS = 7000
export const LEAST = 2, MOST = 10
/** For the best plan, and for everyone else who lives. */
export const BEST_PRIZE = 900, ALIVE_PRIZE = 450
const PLAN_LETTERS = 300, STORY_LETTERS = 260
/** How many of the disasters have to come up in a group before one may come again. */
const REST = 0.7

const same = (ids, others) => ids.some(id => others.includes(id))
/** On one line, without anything that would change how the rest of the message looks. */
const flat = (text, most = Infinity) => { const letters = [...String(text ?? '').replace(/[*_~`]/g, '').replace(/\s+/g, ' ').trim()]; return letters.length > most ? `${letters.slice(0, most).join('').trimEnd()}...` : letters.join('') }
/** The link to the chat with the bot has the first words typed already. */
const planIn = text => flat(text, PLAN_LETTERS).replace(/^my plan\s*:\s*/i, '')
const isPlan = plan => plan.split(' ').length > 1 && /\p{L}{2}/u.test(plan)

/** What the judge said about each plan, in the same order, or an error when one is missing. */
export function readVerdicts(results, count) {
  return Array.from({ length: count }, (_, at) => {
    const found = Array.isArray(results) ? results.find(result => Number(result?.who) === at + 1) : null
    if (!found) throw new Error(`No verdict on plan ${at + 1}`)
    if (['unfit', 'worrying'].includes(found.flag)) return { isSkipped: true, isWorrying: found.flag === 'worrying', lives: false, score: 0, story: '' }
    const story = flat(String(found.story ?? '').replace(/https?:\/\/\S+/g, ''), STORY_LETTERS)
    if (!story || typeof found.survives !== 'boolean') throw new Error(`No clear verdict on plan ${at + 1}`)
    return { isSkipped: false, lives: found.survives, score: Number(found.score) || 0, story }
  })
}

/**
 * Something terrible happens to everyone who joined. They text the bot their plan in private, and the AI decides who lives and how the others end.
 * The bot never writes to anyone first here, it only answers their plan, and `dm(ids, text)` is for one that sounds like someone isn't well. `judge({ chat, disaster, plans })` returns a list of { who, flag, survives, score, story }
 * with `who` counted from 1. `say(chat, content)` sends something and returns the sent message, or changes an earlier one with `edit: key`, and
 * `pay(chat, ids, amount)` returns how many coins someone really got.
 */
export function createSurvive({ store = { data: {}, save() {} }, say, dm = () => {}, judge, link = () => '', draw, pay, mark = () => {}, beat = () => {}, random = randomInt, later = setTimeout }) {
  const games = new Map(), used = store.data.used ??= {}
  /** Does something later, unless the game is over or further along by then. */
  const after = (chat, game, ms, act) => {
    const step = game.step
    later(() => { if (games.get(chat) === game && game.step === step) act() }, ms)?.unref?.()
  }
  const enter = (game, stage) => { game.stage = stage; return ++game.step }
  const isOn = (chat, game, step) => games.get(chat) === game && game.step === step
  const tell = async (chat, text, about = []) => { try { return await say(chat, { text, ...(about.length && { mentions: about.map(({ ids }) => ids[0]) }) }) } catch (error) { console.error('Could not post in /survive:', error.message); return null } }
  const cancel = (chat, line) => { games.delete(chat); tell(chat, line) }
  const change = (chat, post, text) => post?.then(sent => sent?.key && say(chat, { text: text(), edit: sent.key })).catch(error => console.error('Could not change a message:', error.message))

  const poster = game => LINES.surviveLobby({ names: game.players.map(({ name }) => name), seconds: LOBBY_MS / 1000, least: LEAST, most: MOST, open: game.stage === 'lobby' })
  const repaint = (chat, game) => change(chat, game.post, () => poster(game))
  const scene = game => LINES.surviveScene({ disaster: game.disaster, seconds: PLAN_MS / 1000, link: game.stage === 'plan' ? link() : '', ready: game.players.filter(({ plan }) => plan).map(({ name }) => name), total: game.players.length, open: game.stage === 'plan' })

  function pickDisaster(chat) {
    const recent = used[chat] ?? [], fresh = DISASTERS.filter(each => !recent.includes(each)), picked = fresh[random(fresh.length)]
    used[chat] = [...recent, picked].slice(-Math.floor(DISASTERS.length * REST))
    store.save()
    return picked
  }

  function begin(chat, game) {
    if (game.players.length < LEAST) return cancel(chat, LINES.surviveFew(LEAST))
    enter(game, 'plan')
    repaint(chat, game)
    game.disaster = pickDisaster(chat)
    game.scene = tell(chat, scene(game))
    after(chat, game, NUDGE_MS, () => {
      const slow = game.players.filter(({ plan }) => !plan)
      tell(chat, LINES.surviveNudge(slow.map(({ ids }) => tag(ids[0])), (PLAN_MS - NUDGE_MS) / 1000), slow)
    })
    after(chat, game, PLAN_MS, () => decide(chat, game))
  }

  async function decide(chat, game) {
    const step = enter(game, 'judge'), planned = game.players.filter(({ plan }) => plan)
    change(chat, game.scene, () => scene(game))
    if (!planned.length) return cancel(chat, LINES.surviveNobody)
    await tell(chat, LINES.surviveJudging)
    let verdicts = null
    for (let tries = 0; tries < 2 && !verdicts && isOn(chat, game, step); tries++) {
      try { verdicts = readVerdicts(await judge({ chat, disaster: game.disaster, plans: planned.map(({ plan }) => plan) }), planned.length) } catch (error) { console.error('Could not judge the plans:', error.message) }
    }
    if (!isOn(chat, game, step)) return
    if (!verdicts) return cancel(chat, LINES.surviveBroken)
    planned.forEach((player, at) => Object.assign(player, verdicts[at]))
    // That's no game any more, and nobody else hears why it was left out.
    for (const { ids } of planned.filter(({ isWorrying }) => isWorrying)) Promise.resolve(dm(ids, LINES.surviveCare)).catch(error => console.error('Could not write in private:', error.message))
    // Whoever was first with it wins when two are just as good.
    game.best = planned.filter(({ lives }) => lives).sort((a, b) => b.score - a.score || a.plannedAt - b.plannedAt)[0] ?? null
    game.queue = planned.filter(player => player !== game.best)
    for (let at = game.queue.length - 1; at > 0; at--) { const to = random(at + 1), { queue } = game; [queue[at], queue[to]] = [queue[to], queue[at]] }
    if (game.best) game.queue.push(game.best)
    const idle = game.players.filter(({ plan }) => !plan)
    if (idle.length) await tell(chat, LINES.surviveIdle(idle.map(({ name }) => name)))
    if (isOn(chat, game, step)) next(chat, game)
  }

  /** How it went for each of them, one after the other. */
  async function next(chat, game) {
    const step = enter(game, 'show'), player = game.queue.shift()
    if (!player) return finish(chat, game)
    await tell(chat, player.isSkipped ? LINES.surviveSkipped(player.name) : LINES.surviveTold({ name: player.name, plan: player.plan, lives: player.lives, story: player.story }))
    if (isOn(chat, game, step)) after(chat, game, GAP_MS, () => next(chat, game))
  }

  async function finish(chat, game) {
    games.delete(chat)
    const { best, players } = game, alive = players.filter(({ lives }) => lives).sort((a, b) => (b === best) - (a === best) || b.score - a.score)
    const rows = [...alive, ...players.filter(({ lives }) => !lives)].map(player => ({ ids: player.ids, name: player.name, lives: Boolean(player.lives), isSkipped: Boolean(player.isSkipped), isBest: player === best, paid: player.lives ? pay(chat, player.ids, player === best ? BEST_PRIZE : ALIVE_PRIZE) : 0 }))
    for (const { ids, name } of rows) mark(chat, ids, name, 'played:survive')
    if (best) for (const what of ['surviveWins', 'won:survive']) mark(chat, best.ids, best.name, what)
    const text = LINES.surviveEnd(rows)
    const board = best && draw ? { title: 'survivors', ids: best.ids, rows: rows.map(({ name, lives, isSkipped, isBest, paid }) => ({ name, value: isSkipped ? '' : lives ? 'alive' : 'dead', note: paid ? `+${paid} coins` : isBest ? 'best plan' : '' })) } : null
    await (board ? pictured({ text }, draw, board).then(content => say(chat, content)).catch(() => tell(chat, text)) : tell(chat, text))
    if (best) beat(chat, 'survive', [best], players.filter(player => player !== best))
  }

  return {
    isOn: chat => games.has(chat),
    isLobby: chat => games.get(chat)?.stage === 'lobby',
    isStarter: (chat, ids) => Boolean(games.get(chat)) && same(games.get(chat).starter, ids),
    stop: chat => games.delete(chat),
    /** Opens a game people join with a reaction. Whoever opens it is in. */
    open(chat, ids, name) {
      const game = { stage: 'lobby', step: 0, starter: ids, messageId: null, plans: 0, players: [{ ids, name: flat(name) || 'someone' }] }
      games.set(chat, game)
      game.post = tell(chat, poster(game))
      game.post.then(sent => {
        game.messageId = sent?.key?.id ?? null
        // Nobody can react to a message that never arrived.
        if (!game.messageId && games.get(chat) === game) games.delete(chat)
      })
      after(chat, game, LOBBY_MS, () => begin(chat, game))
    },
    /** Starts without waiting for the rest of the minute. Returns whether there are enough people. */
    go(chat) {
      const game = games.get(chat)
      if (game?.stage !== 'lobby' || game.players.length < LEAST) return false
      begin(chat, game)
      return true
    },
    /** A reaction to the first message lets people in, and taking it back lets them out again. */
    reacted(chat, ids, name, messageId, emoji) {
      const game = games.get(chat)
      if (game?.stage !== 'lobby' || !game.messageId || messageId !== game.messageId || !ids.length) return false
      const at = game.players.findIndex(player => same(player.ids, ids))
      if (Boolean(emoji) === at >= 0) return true
      if (emoji) game.players.push({ ids, name: flat(name) || 'someone' })
      else if (at > 0) game.players.splice(at, 1)
      else return true
      if (game.players.length === MOST) begin(chat, game)
      else repaint(chat, game)
      return true
    },
    /** What someone sends in private. Returns what to answer, or null when it's about something else. */
    heard(ids, text) {
      if (/^\s*\//.test(text)) return null
      const theirs = [...games].flatMap(([chat, game]) => { const player = game.players.find(player => same(player.ids, ids)); return player ? [{ chat, game, player }] : [] })
      const open = theirs.filter(({ game }) => game.stage === 'plan')
      // In two groups at once, the one that still waits for them comes first.
      const { chat, game, player } = open.find(({ player }) => !player.plan) ?? open.at(-1) ?? {}
      if (!game) return theirs.some(({ game }) => game.stage === 'judge') ? LINES.surviveLate : null
      const plan = planIn(text), isFirst = !player.plan
      if (!isPlan(plan)) return LINES.surviveShort
      player.plan = plan
      if (!isFirst) return LINES.surviveChanged
      player.plannedAt = ++game.plans
      if (game.plans === game.players.length) { decide(chat, game); return LINES.surviveLast }
      change(chat, game.scene, () => scene(game))
      return LINES.surviveGot
    }
  }
}
