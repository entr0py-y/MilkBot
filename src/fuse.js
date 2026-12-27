import { randomInt } from 'node:crypto'
import { categoryIn, findThing } from './things.js'
import { LINES } from './voice.js'

const LOBBY_MS = 55_000
const NO_HOST_MS = 25_000
const RETRY_MS = 6000
const TRIES = 3
const SILENCE_MS = 4 * 60_000
const MOST_ANSWERS = 80
const REMEMBER = 12

/** Whether another bot says a game can be joined. Its help text talks about joining too, but tells you to send the command first. */
const isLobby = text => text.length >= 20 && /fuse|💣/i.test(text) && /[#💣]/u.test(text) && /\bjoin/i.test(text) && !/send\W+#fuse/i.test(text)
/** How that bot wants to be told, as far as it says so. Only these can ever be sent, whatever the message asks for. */
const joinWord = text => (/#(?:fuse )?(?:join|in)\b/i.exec(text)?.[0] ?? /\b(?:send|text|type|say|reply)\s+(?:with\s+)?[^\w\s]*(join|in|me)\b/i.exec(text)?.[1] ?? (/#fuse\b/i.test(text) ? '#fuse' : '#join')).toLowerCase()
const isOver = text => /\b(?:wins?|won|winner|game over|last one (?:left|standing))\b/i.test(text)
/** After an explosion there's a new category, so what was asked before no longer matters. */
const isBoom = text => /💥|💔|\bboom\b|went off|explode/i.test(text)
const isCancelled = text => /\b(?:not enough|nobody (?:else )?joined|no one (?:else )?joined|cancell?ed|called off)\b/i.test(text)

/** What the AI came up with, or null when it's anything but a plain name. The other bot's texts go into the question, so nothing else may come out. */
export const tidy = answer => {
  const text = String(answer ?? '').replace(/\s+/g, ' ').trim().replace(/[.!]+$/, '')
  return /^[\p{L}\p{N}][\p{L}\p{M}\p{N} .'&-]{1,39}$/u.test(text) ? text : null
}

/**
 * Plays #fuse, a word game another bot in the group runs, when the owner asks. It reads that bot's messages, and answers when it's tagged.
 * `say(chat, text)` sends a message. `ask({ messages, used })` has the AI name something, and is only needed for categories /bomb doesn't have.
 */
export function createFuse({ say, ask, random = randomInt, later = setTimeout, now = Date.now }) {
  const games = new Map()
  /** The last game people could join in each chat. */
  const lobbies = new Map()
  const after = (chat, game, ms, act) => { later(() => { if (games.get(chat) === game) act() }, ms)?.unref?.() }

  function quietly(chat, game) {
    after(chat, game, SILENCE_MS, () => now() - game.heard >= SILENCE_MS ? games.delete(chat) : quietly(chat, game))
  }

  /** Whether the bomb is with the bot. A message can tag two people, like who answered and who's next, and the last one counts. */
  function isMine({ me, name }, text, mentions) {
    const tags = [...text.matchAll(/@(\d{5,})/g)].map(match => match[1])
    if (tags.length) return me.some(id => id.split('@')[0] === tags.at(-1))
    if (mentions.length) return mentions.at(-1) && me.includes(mentions.at(-1))
    return name.length > 2 && text.toLowerCase().includes(name.toLowerCase())
  }

  async function answer(chat, game, turn, left = TRIES) {
    if (game.answers >= MOST_ANSWERS) return games.delete(chat)
    const known = game.texts.map(categoryIn).findLast(Boolean)
    const options = known?.items.filter(item => !game.used.some(said => said === item || findThing(known, said) === item)) ?? []
    const thing = options.length ? options[random(options.length)] : tidy(await ask({ messages: game.texts, used: game.used.slice(-60) }).catch(error => { console.error('No idea for #fuse:', error.message); return null }))
    // By now it may have gone off, or be someone else's.
    if (games.get(chat) !== game || game.turn !== turn) return
    if (thing) {
      game.answers++
      game.used.push(thing.toLowerCase())
      await say(chat, thing)
    }
    // When nothing happens, it wasn't right.
    if (left > 1) after(chat, game, RETRY_MS, () => { if (game.turn === turn) return answer(chat, game, turn, left - 1) })
  }

  return {
    isOn: chat => games.has(chat),
    /** Joins the game that's open, or starts one. `me` are the bot's own ids. */
    async begin(chat, { me, name }) {
      const open = lobbies.get(chat), isOpen = open && now() - open.at < LOBBY_MS
      const game = { me, name, host: isOpen ? open.host : null, joined: isOpen, playing: false, texts: [], used: [], turn: 0, answers: 0, heard: now() }
      games.set(chat, game)
      quietly(chat, game)
      if (!isOpen) after(chat, game, NO_HOST_MS, () => { if (!game.host) { games.delete(chat); return say(chat, LINES.fuseNobody) } })
      await say(chat, isOpen ? open.join : '#fuse')
    },
    stop: chat => games.delete(chat),
    /** Looks at every message in the group. Returns whether it came from the bot that runs the game, which then needs no other answer. */
    saw(chat, { sender, text, mentions = [] }) {
      if (isLobby(text)) lobbies.set(chat, { at: now(), host: sender, join: joinWord(text) })
      const game = games.get(chat)
      if (!game) return false
      if (!game.host && isLobby(text)) game.host = sender
      if (!game.host?.some(id => sender.includes(id))) {
        // What others say counts as used, right or wrong.
        if (game.playing && text.length <= 40 && text.trim().split(/\s+/).length <= 4) game.used.push(text.trim().toLowerCase())
        return false
      }
      game.heard = now()
      game.turn++
      if (isLobby(text)) return true
      if (isCancelled(text) || (game.playing && isOver(text))) { games.delete(chat); return true }
      game.playing = true
      game.texts = [...(isBoom(text) ? [] : game.texts), text.slice(0, 500)].slice(-REMEMBER)
      if (isMine(game, text, mentions)) {
        const { turn } = game
        after(chat, game, 800 + random(1500), () => { if (game.turn === turn) return answer(chat, game, turn) })
      }
      return true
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
