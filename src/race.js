export const ROUNDS = 15
/** What each round of a race adds to the prizes, so a longer one pays more. The first three get these, everyone else with a point the last one. */
const PER_ROUND = [90, 60, 30], TOOK_PART = 20
/** More players, bigger prizes: +20% for every player past two, up to double. */
export const prizeScale = players => Math.min(2, Math.max(1, 1 + 0.2 * (players - 2)))
const roundTo50 = coins => Math.round(coins / 50) * 50
/** What a race of this many rounds pays with this many players: the first three, and everyone else who scored. */
export const prizesFor = (players, rounds = ROUNDS) => {
  const scaled = perRound => roundTo50(perRound * rounds * prizeScale(players))
  return { prizes: PER_ROUND.map(scaled), tookPart: scaled(TOOK_PART) }
}
const JOIN_MS = 30_000
const HINT_MS = 10_000
const ROUND_MS = 22_000
const GAP_MS = 2000
const MAX_WRONG = 3
const STUCK_MS = 90_000

/** One id per person. The hidden one comes first, because it never changes. */
export const personOf = ids => ids.find(id => id.endsWith('@lid')) ?? ids[0]
/** A name to guess with only the first letters left. */
export const hintFor = name => name.replace(/\B[a-z]/g, '_').split('').join(' ')

/**
 * Many questions in a row, for everyone who joined by reacting to the first message. Whoever has the most points at the end wins.
 * `ask(race)` returns the next question, or a promise of it, or null when there is none. `isRight(question, text)` checks an answer.
 * When nobody is right or wrong on their own, `read(question, text)` gives what someone said, or null, and at the end of the round `judge(question, said)`
 * gets everyone's as { name, value }, first come first, and returns them best first with their `points`. `needs` is how many people it takes, and
 * `hintsAt` when the hints of a question come.
 */
export function createRaces({ ask, isRight, read, judge, needs = 1, hintsAt = [HINT_MS], later = setTimeout }) {
  const races = new Map()
  const isOn = race => races.get(race.chat) === race
  const wait = (ms, act) => { later(async () => { try { await act() } catch (error) { console.error('A race got stuck:', error.message) } }, ms)?.unref?.() }
  const same = (one, other) => one.some(id => other.includes(id))
  const player = (ids, name) => ({ ids, name: (name ?? '').replace(/[*_~`]/g, '').trim() || 'someone', score: 0, lastAt: 0 })
  /** Telling people something never stops the race, even when it can't be sent, or gets stuck on its way. */
  const tell = async (race, what, ...about) => { try { return await Promise.race([race.on[what](...about), new Promise(resolve => { setTimeout(resolve, STUCK_MS, null).unref() })]) } catch (error) { console.error('Could not post in a race:', error.message); return null } }

  function finish(race) {
    races.delete(race.chat)
    return tell(race, 'done', [...race.players].sort((a, b) => b.score - a.score || a.lastAt - b.lastAt))
  }

  /** The time is over, or everyone has said something. */
  async function close(race, { question, number, total, said }) {
    race.current = null
    const results = judge?.(question, [...said].map(([player, value]) => ({ player, name: player.name, value })))
      .map(({ player, points = 0, ...result }) => {
        if (points) { player.score += points; player.lastAt = ++race.points }
        return { ...result, points, score: player.score }
      })
    await tell(race, 'late', question, { number, total, results })
    wait(GAP_MS, () => next(race))
  }

  async function next(race) {
    if (!isOn(race)) return
    if (race.round >= race.rounds) return finish(race)
    const question = await ask(race)
    if (!isOn(race)) return
    if (!question) {
      // Points that were already made still count.
      if (race.round) return finish(race)
      races.delete(race.chat)
      return tell(race, 'broken')
    }
    const round = { question, number: ++race.round, total: race.rounds, wrong: new Map(), said: new Map() }
    race.current = round
    const isStill = act => () => isOn(race) && race.current === round ? act() : undefined
    // The time only starts once people can see it.
    await tell(race, 'round', question, round)
    round.isShown = true
    if (!read) hintsAt.forEach((ms, at) => wait(ms, isStill(() => tell(race, 'hint', question, round, at))))
    wait(ROUND_MS, isStill(() => close(race, round)))
  }

  return {
    isOn: chat => races.has(chat),
    isStarter: (chat, ids) => Boolean(races.get(chat) && same(races.get(chat).starter, ids)),
    /** Whether the questions have started. In between two of them, answers that came a moment too late still arrive. */
    isRunning: chat => Boolean(races.get(chat)?.round),
    /** Whether someone is one of the players. */
    isIn: (chat, ids) => Boolean(races.get(chat)?.players.some(player => same(player.ids, ids))),
    /** Whether someone has given their one answer in this round. */
    hasSaid: (chat, ids) => [...races.get(chat)?.current?.said.keys() ?? []].some(player => same(player.ids, ids)),
    /** The question people are answering right now. */
    current: chat => races.get(chat)?.current?.question ?? null,
    /** `on` has what to send: open, joined (who's in, as a change to the first one), empty, begin, round, hint, late, done and broken. Only `open` has to return the sent message. */
    async start(chat, { starter = [], name, rounds = ROUNDS, on }) {
      // Whoever starts it is in without having to react.
      const race = { chat, starter, rounds, on, lobby: null, players: starter.length ? [player(starter, name)] : [], round: 0, had: [], current: null, points: 0 }
      races.set(chat, race)
      const key = (await tell(race, 'open', race.players))?.key, id = key?.id
      if (!isOn(race)) return
      // Nobody can react to a message that never arrived.
      if (!id) return races.delete(chat)
      race.lobby = id
      race.key = key
      wait(JOIN_MS, async () => {
        if (!isOn(race)) return
        race.lobby = null
        if (race.players.length < needs) { races.delete(chat); return tell(race, 'empty') }
        await tell(race, 'begin', race.players)
        wait(GAP_MS, () => next(race))
      })
    },
    /** Someone reacted to a message. On the first one that lets them in, and taking it back lets them out again. */
    reacted(chat, ids, name, messageId, emoji) {
      const race = races.get(chat)
      if (!race?.lobby || messageId !== race.lobby || !ids.length) return false
      const at = race.players.findIndex(player => same(player.ids, ids))
      // Another emoji from someone who is already in changes nothing.
      if (Boolean(emoji) === at >= 0) return true
      // Whoever started it stays in, also when they take a reaction back.
      if (!emoji && same(race.starter, ids)) return true
      if (emoji) race.players.push(player(ids, name))
      else race.players.splice(at, 1)
      // The message people react to says who's in, right away.
      tell(race, 'joined', race.players, race.key)
      return true
    },
    /** Ends it without a winner. */
    stop: chat => races.delete(chat),
    /**
     * Plays an answer. Returns { question, number, total, score } for the first right one, { out: true } once when someone has used up their
     * wrong ones, and null when there is nothing to say, like for people who didn't join.
     */
    guess(chat, ids, text) {
      const race = races.get(chat), round = race?.current, player = race?.players.find(player => same(player.ids, ids))
      if (!round || !player) return null
      if (read) {
        // A late answer to the last question would be taken for this one, while it's still on its way.
        if (!round.isShown) return null
        const value = read(round.question, text)
        // Only the first one counts, or people would wait for the others and go one higher.
        if (value === null || round.said.has(player)) return null
        round.said.set(player, value)
        if (round.said.size === race.players.length) close(race, round).catch(error => console.error('A race got stuck:', error.message))
        return { value }
      }
      const wrong = round.wrong.get(player) ?? 0
      if (wrong >= MAX_WRONG) return null
      if (!isRight(round.question, text)) {
        round.wrong.set(player, wrong + 1)
        return wrong + 1 === MAX_WRONG ? { out: true } : null
      }
      race.current = null
      player.score++
      player.lastAt = ++race.points
      wait(GAP_MS, () => next(race))
      return { question: round.question, number: round.number, total: round.total, score: player.score }
    }
  }
}
