import { randomInt } from 'node:crypto'
import { categoryIn, findThing } from './things.js'
import { LINES } from './voice.js'

/** A game can be joined for a minute. The rest is left for the reaction to arrive. */
const LOBBY_MS = 57_000
const NO_HOST_MS = 25_000
const RETRY_MS = 6000
const TRIES = 4
const SILENCE_MS = 4 * 60_000
const MOST_ANSWERS = 80
const REMEMBER = 8
const JOIN_WITH = '💣'

/** "React with anything in the next 60s to join." People also tell each other to react, but not like that. Whoever's closed says so in the same message, which gets edited. */
const isLobby = text => /💣|fuse/iu.test(text) && /\breact\b[^.]*\bnext \d+ ?s\w*\b[^.]*\bjoin\b/i.test(text)
const isClosed = text => /\bclosed\b/i.test(text)
/** "Name *a shape*", which starts a round. */
const askedIn = text => /\bname\s+\*([^*\n]{2,60})\*/i.exec(text)?.[1].trim() ?? null
/** The same bot has lots of other commands, so only what's clearly about this game counts. */
const isAbout = text => /💣|💥/u.test(text) || Boolean(askedIn(text))
const isOver = text => /💣|💥|🏆|\bfuse\b/iu.test(text) && !askedIn(text) && /\b(?:wins?|won|winner|game over|last one (?:left|standing)|not enough|nobody (?:else )?joined|called off)\b/i.test(text)
const WRONG = /^(?:❌|✖|❎|🚫|⛔|👎|🔁|♻)/u
const RIGHT = /^(?:✅|☑|✔|⚽)/u

/** What the AI came up with, or null when it's anything but a plain name. The other bot's texts go into the question, so nothing else may come out. */
export const tidy = answer => {
  const text = String(answer ?? '').replace(/\s+/g, ' ').trim().replace(/[.!]+$/, '')
  return /^[\p{L}\p{N}][\p{L}\p{M}\p{N} .'&-]{1,39}$/u.test(text) ? text : null
}

/**
 * Plays #fuse, a word game another bot in the group runs, when the owner asks. That bot opens a game people join with a reaction, then tags
 * whoever has the bomb. A right answer gets a ✅. Games are followed from the start, so the owner can ask before, while it's open, or after joining.
 * `say(chat, text)` sends a message and returns its id, `react(chat, key, emoji)` reacts to one. `ask({ category, messages, used })` has the AI
 * name something, and is only needed for categories /bomb doesn't have.
 */
export function createFuse({ say, react, ask, random = randomInt, later = setTimeout, now = Date.now }) {
  const games = new Map()
  const after = (chat, game, ms, act) => { later(() => { if (games.get(chat) === game) return act() }, ms)?.unref?.() }
  const isAlive = game => Boolean(game) && now() - game.heard < SILENCE_MS

  /** `me` is set once the bot plays along. Until then it only watches. */
  const open = (chat, facts) => {
    const game = { me: null, host: null, key: null, closed: false, at: now(), heard: now(), category: null, texts: [], used: [], turn: 0, mine: false, answers: 0, lastId: null, ...facts }
    games.set(chat, game)
    return game
  }
  const join = (chat, game) => react(chat, game.key, JOIN_WITH)

  /** Whether the bomb is with the bot. When a message tags several people, the last one has it. */
  function isMine({ me }, text, mentions) {
    if (!me || !(askedIn(text) || /you have it/i.test(text) || (/💣/u.test(text) && !/💥|\b(?:boom|went off|lost|loses|out)\b/iu.test(text)))) return false
    const tag = [...text.matchAll(/@(\d{5,})/g)].at(-1)?.[1]
    return tag ? me.some(id => id.split('@')[0] === tag) : me.includes(mentions.at(-1))
  }

  function takeTurn(chat, game) {
    const { turn } = game
    game.tries = TRIES
    after(chat, game, 800 + random(1200), () => { if (game.turn === turn) return answer(chat, game, turn) })
  }

  async function answer(chat, game, turn) {
    if (!game.mine || game.tries-- <= 0 || game.answers >= MOST_ANSWERS) return
    const attempt = game.attempt = (game.attempt ?? 0) + 1
    const known = categoryIn(game.category ?? game.texts.join('\n'))
    const options = known?.items.filter(item => !game.used.some(said => findThing(known, said) === item)) ?? []
    const thing = options.length ? options[random(options.length)] : tidy(await ask({ category: game.category, messages: game.category ? [] : game.texts, used: game.used.slice(-60) })
      .catch(error => { console.error('No idea for #fuse:', error.message); return null }))
    // By now it may have gone off, or be someone else's.
    if (games.get(chat) !== game || game.turn !== turn || !game.mine || game.attempt !== attempt) return
    if (thing) {
      game.answers++
      game.used.push(thing.toLowerCase())
      game.lastId = await say(chat, thing)
    }
    // When nothing happens, it wasn't right.
    after(chat, game, RETRY_MS, () => { if (game.turn === turn && game.attempt === attempt) return answer(chat, game, turn) })
  }

  return {
    isOn: chat => Boolean(games.get(chat)?.me) && isAlive(games.get(chat)),
    /**
     * Plays along: in the game that's open, in one that's running, or in a new one. `me` are the bot's own ids, and `quoted` the message the
     * owner replied to, as { key, text, author }, which may be a game from before the bot was started. Returns what to tell the owner, if anything.
     */
    async begin(chat, { me, quoted }) {
      let game = games.get(chat)
      if (quoted && isLobby(quoted.text) && !isClosed(quoted.text) && game?.key?.id !== quoted.key.id) game = open(chat, { host: quoted.author, key: quoted.key })
      if (isAlive(game) && game.host) {
        game.me = me
        if (!game.closed && !game.category && now() - game.at < LOBBY_MS) { await join(chat, game); return '' }
        // The bot may be in it already, because someone joined from its phone. It may even be its turn.
        if (game.last && isMine(game, game.last.text, game.last.mentions)) { game.mine = true; takeTurn(chat, game) }
        return LINES.fuseRunning
      }
      game = open(chat, { me })
      after(chat, game, NO_HOST_MS, () => { if (!game.host) { games.delete(chat); return say(chat, LINES.fuseNobody) } })
      await say(chat, '#fuse')
      return ''
    },
    stop(chat) {
      const was = this.isOn(chat)
      games.delete(chat)
      return was
    },
    /** Looks at every message in the group. Returns whether it came from the bot that runs the game, which then needs no other answer. */
    saw(chat, { sender, text, mentions = [], key = null, isOwner = false }) {
      let game = isAlive(games.get(chat)) ? games.get(chat) : null
      if (!isOwner && isLobby(text)) {
        // Whoever asked the bot to play before there was a game meant this one.
        game = open(chat, { host: sender, key, closed: isClosed(text), me: game && !game.host ? game.me : null })
        if (game.me && !game.closed) after(chat, game, 1000, () => join(chat, game))
        return true
      }
      if (!game?.host) return false
      if (!game.host.some(id => sender.includes(id))) {
        // What others say counts as used, right or wrong.
        if (game.category && text.length <= 40 && text.trim().split(/\s+/).length <= 4) game.used.push(text.trim().toLowerCase())
        return false
      }
      if (isOver(text)) { games.delete(chat); return true }
      if (!isAbout(text)) return true
      game.heard = now()
      game.turn++
      game.closed = true
      const category = askedIn(text)
      if (category) Object.assign(game, { category, used: [] })
      game.texts = [...game.texts, text.slice(0, 500)].slice(-REMEMBER)
      game.last = { text, mentions }
      game.mine = isMine(game, text, mentions)
      if (game.mine) takeTurn(chat, game)
      return true
    },
    /** The message people join with was edited, which is how it says that it's closed. */
    edited(chat, id, text) {
      const game = games.get(chat)
      if (game?.key?.id === id && isClosed(text)) game.closed = true
    },
    /** A reaction from the other bot to the last answer: ✅ is right, and after ❌ there's no point in waiting. */
    reacted(chat, sender, id, emoji) {
      const game = games.get(chat)
      if (!game?.mine || !id || id !== game.lastId || !game.host.some(each => sender.includes(each))) return
      if (RIGHT.test(emoji)) game.mine = false
      else if (WRONG.test(emoji)) {
        const { turn } = game
        after(chat, game, 500, () => { if (game.turn === turn) return answer(chat, game, turn) })
      }
    }
  }
}

/** Reads "play fuse with me" or "stop playing fuse". Null for anything else. */
export function readFuse(prompt) {
  if (prompt.length > 80 || !/#?\bfuse\b/i.test(prompt)) return null
  if (/\b(?:stop|quit|leave|band)\b/i.test(prompt)) return 'stop'
  return /\b(?:play|join|khel\w*)\b/i.test(prompt) ? 'play' : null
}
/** Reads "play bomb with me". */
export const wantsBomb = prompt => prompt.length <= 80 && /\b(?:play|khel\w*)\b.*\bbomb\b/i.test(prompt)
