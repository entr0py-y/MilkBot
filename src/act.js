import { randomInt } from 'node:crypto'
import { isFlag } from './flags.js'
import { HEROES } from './heroes.js'
import { CATEGORIES, findThing, simple } from './things.js'
import { LINES } from './voice.js'

const ROUND_MS = 120_000
const HINT_MS = 70_000
const SKIPS = 2
const REMEMBER = 120
/** How long someone still hears that they're too late, instead of a chat with the AI. */
const LATE_MS = 10 * 60_000
export const ACT_PRIZE = 30

/** What can be acted out, by what people type after /act. Without anything it's one of the first three. */
const KINDS = { movie: ['a movie'], game: ['a video game'], show: ['a TV show or cartoon'], hero: ['a Marvel character', 'a DC character'], food: ['a food'], job: ['a job'], animal: ['an animal'] }
const USUAL = ['movie', 'game', 'show']
export const readKind = text => {
  const word = text.toLowerCase().trim().replace(/^a(?:n)? /, '').replace(/^(?:tv(?: show)?|series|cartoon)s?$/, 'show').replace(/^films?$/, 'movie').replace(/^heroes$/, 'hero').replace(/s$/, '')
  return Object.hasOwn(KINDS, word) ? word : null
}

const same = (ids, others) => ids.some(id => others.includes(id))
/** Letters and numbers, also the ones in circles and squares. Number emojis like 7\ufe0f\u20e3 are fine. */
const WORDS = /[\p{L}\p{N}\u24b6-\u24e9\u{1F110}-\u{1F16F}\u{1F172}-\u{1F17D}\u{1F180}-\u{1F18D}\u{1F19B}-\u{1F1AC}\u{1F1E6}-\u{1F1FF}]/u
/** Whether there's anything to read in a text. Flags are emojis, but their letters on their own can spell things. */
export const hasWords = text => WORDS.test(text.replace(/[0-9#*]\ufe0f?\u20e3|\u2139/g, '').replace(/\p{Regional_Indicator}{2}/gu, pair => isFlag(pair) ? '' : pair))
const hasEmojis = text => /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(text)

/** Short for something in the lists, but nobody who texts just this means League of Legends. */
const CHATTER = new Set('lol wow got ff cap you bob gg op'.split(' '))
/** What people put around a guess. "bro i think its titanic" is only about Titanic, but "my teacher said no" isn't about teachers. */
const AROUND = new Set('is it its the a an this that thats was i im think guess maybe probably wait oh ohh omg bro bruh bhai yaar lol ok okay yes no nah hai kya ye yeh toh obviously definitely surely sure must be for ig easy ez duh right correct answer might could looks like or what pakka hoga arre are haan han na re movie film game show series cartoon character hero animal job food'.split(' '))
const wordsIn = text => text.replace(/&/g, ' and ').split(/\s+/).map(simple).filter(Boolean)
/** Whether a name is somewhere in a text, as at least `fewest` whole words: "omg toy story for real" says "toy story". */
function says(text, { names }, item, fewest = 1) {
  const words = wordsIn(text).slice(0, 200)
  return words.some((_, from) => words.slice(from, from + 8).some((_, more) => { const name = words.slice(from, from + more + 1).join(''); return more + 1 >= fewest && name.length >= 4 && names.get(name) === item }))
}

/** Heroes only collectors know. Nobody could act Aquababy, and nobody would guess it. */
const OBSCURE = new Set(HEROES.filter(({ stars }) => stars < 3).map(({ name }) => simple(name)))

/**
 * Charades with emojis: the bot tells one person in private what they are, they act it out in the group with nothing but emojis, and the first
 * to name it wins. The lists are the ones /bomb uses, so there's no AI. `say(chat, text)` sends something, and `pay(chat, ids, amount)` returns
 * how many coins someone really got.
 */
export function createAct({ say, pay, mark = () => {}, random = randomInt, later = setTimeout, now = Date.now }) {
  const games = new Map()
  const used = new Map()
  /** Who was acting last in each group, and until when. */
  const ended = new Map()
  const end = chat => { const game = games.get(chat); games.delete(chat); if (game) ended.set(chat, { ids: game.ids, at: now() }) }
  const after = (chat, game, ms, act) => { later(() => { if (games.get(chat) === game) act() }, ms)?.unref?.() }

  function choose(chat, category) {
    const recent = used.get(chat) ?? []
    // "It" and "300" can't be told from people just talking, or from counting.
    const items = category.items.filter(item => simple(item).length >= 4 && /[a-z]/i.test(item) && !(/character/.test(category.name) && OBSCURE.has(simple(item)))), fresh = items.filter(item => !recent.includes(item))
    const secret = (fresh.length ? fresh : items)[random(fresh.length || items.length)]
    used.set(chat, [...recent, secret].slice(-REMEMBER))
    return secret
  }
  /** Runs the clock from now on. A skip starts it again. */
  function run(chat, game) {
    const { secret } = game
    after(chat, game, HINT_MS, () => { if (game.secret === secret && game.acted) say(chat, LINES.actHint(secret.replace(/\B[a-z0-9]/gi, '_').split('').join(' '))) })
    after(chat, game, ROUND_MS, () => { if (game.secret === secret) { end(chat); say(chat, (game.acted ? LINES.actOver : LINES.actFroze)(game.name, secret)) } })
  }

  return {
    isOn: chat => games.has(chat),
    isActor: (chat, ids) => Boolean(games.get(chat)) && same(games.get(chat).ids, ids),
    /** Picks something for someone, and returns { secret, category, skips }. The clock waits for `go`, because it has to reach them first. */
    start(chat, ids, name, kind = USUAL[random(USUAL.length)]) {
      const names = KINDS[kind], wanted = names[random(names.length)], category = CATEGORIES.find(({ name }) => name === wanted)
      const game = { ids, name, category, secret: choose(chat, category), skips: SKIPS, acted: false, warned: false, began: now() }
      games.set(chat, game)
      return { secret: game.secret, category: category.name, skips: SKIPS }
    },
    go(chat) { if (games.has(chat)) run(chat, games.get(chat)) },
    /** Ends it and returns what it was. */
    stop(chat) {
      const secret = games.get(chat)?.secret
      end(chat)
      return secret
    },
    /** What someone sends in private. "skip" gets them something else. Null when it's not about the game. */
    skip(ids, text) {
      if (!/^\W*skip\W*$/i.test(text)) return null
      const mine = [...games].filter(([, game]) => same(game.ids, ids)), [chat, game] = mine.findLast(([, game]) => !game.acted) ?? mine.at(-1) ?? []
      if (!game) return [...ended.values()].some(last => same(last.ids, ids) && now() - last.at < LATE_MS) ? LINES.tooLate : null
      if (game.acted) return LINES.actTooLate
      if (!game.skips) return LINES.actNoSkips
      game.skips--
      game.secret = choose(chat, game.category)
      run(chat, game)
      return LINES.actSecret(game.secret, game.category.name, game.skips)
    },
    /** What the one acting sends in the group. Returns what to say about it: words cost a warning first, and then the round. */
    perform(chat, text, hasMedia = false) {
      const game = games.get(chat)
      if (!hasMedia && !hasWords(text)) {
        if (hasEmojis(text)) game.acted = true
        return null
      }
      if (!game.warned && !says(text, game.category, game.secret)) {
        game.warned = true
        return LINES.actWarn
      }
      end(chat)
      return LINES.actCheated(game.name, game.secret)
    },
    /** They changed one of their messages. Fixing a typo from before the round isn't talking, unless it's to say the answer. */
    edited(chat, text, sentAt) {
      const game = games.get(chat)
      // WhatsApp only counts whole seconds.
      return sentAt >= game.began - 1000 || this.isSpoiled(chat, text) ? this.perform(chat, text) : null
    },
    /** Whether a message names it. Wrong guesses are just people talking. */
    isGuess(chat, ids, text) {
      const game = games.get(chat)
      if (!game?.acted || same(game.ids, ids) || CHATTER.has(simple(text))) return false
      // "shrekkkk" is still Shrek.
      const { category, secret } = game, said = text.replace(/(.)\1{2,}/gu, '$1'), words = wordsIn(said), plain = findThing(category, text) ?? findThing(category, said)
      if (plain) return plain === secret
      return words.length <= 12 && (findThing(category, words.filter(word => !AROUND.has(word)).join(' ')) === secret || says(said, category, secret, 2))
    },
    guess(chat, ids, name, text) {
      if (!this.isGuess(chat, ids, text)) return null
      const game = games.get(chat)
      end(chat)
      mark(chat, ids, name, 'actWins')
      return LINES.actWon(game.secret, name, pay(chat, ids, ACT_PRIZE), game.name, pay(chat, game.ids, ACT_PRIZE))
    },
    /** Whether a text gives it away. */
    isSpoiled(chat, text) {
      const game = games.get(chat)
      return Boolean(game) && (findThing(game.category, text) === game.secret || text.split(/[.!?\n]+/).some(part => says(part, game.category, game.secret)))
    }
  }
}
