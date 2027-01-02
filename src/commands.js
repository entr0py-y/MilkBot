import { randomInt } from 'node:crypto'
import { GIVEN, LOST, STOLEN } from './money.js'
import { duration } from './afk.js'
import { fetchAnimeGif, REACTIONS, SOLO_REACTIONS } from './anime.js'
import { config } from './config.js'
import { labelSticker } from './label.js'
import { renderProfileCard } from './profile.js'
import { bombCommands } from './bomb.js'
import { loreCommands } from './lore.js'
import { funCommands, oneOf, pickRandom, tag } from './fun.js'
import { MAX_MINUTES } from './photos.js'
import { cleanPdfName, compressPdf, isPdfDocument, makePdf } from './pdf.js'
import { formatSize, parseResize, resizeImage } from './tools.js'
import { runGroups } from './groups.js'
import { pokeCommands } from './poke.js'
import { rankOf, RANKS, standingOf, xpBoard } from './xp.js'
import { birthdayCommands } from './birthday.js'
import { pictured, renderStrip, STRIP } from './board.js'
import { marryCommands } from './marry.js'
import { GAME_TITLES, playCommands, personOf, runningGame } from './play.js'
import { shopCommands } from './shop.js'
import { itemCommands } from './items.js'
import { MAX_QR_BYTES, qrPicture } from './qr.js'
import { flacInfo, isAudioDocument, toAlac, toModelImage, toOpus, toPicture } from './media.js'
import { EffectError } from './effects.js'
import { isVariant } from './songs.js'
import { clock, downloadTrack, MAX_BYTES, songFileName, SongError } from './songdl.js'
import { footballScores } from './football.js'
import { copify, CopifyError, MAX_COPY_BYTES } from './copify.js'
import { agoOf, chatLines, FEWEST, missedOf, readAsked } from './catchup.js'
import { suggest } from './suggest.js'
import { remindCommands } from './remind.js'
import { readTranslation } from './translate.js'
import { readPlace, weatherIn } from './weather.js'
import { LEAST_BETS } from './stones.js'
import { LINES } from './voice.js'

const ALIASES = {
  s: 'sticker', p: 'profile', d: 'download', m: 'song', sticker: 'sticker', dl: 'download', download: 'download', mp3: 'audio', audio: 'audio', sound: 'sound', song: 'song', songs: 'song', flac: 'flac', lossless: 'flac', alac: 'alac',
  invert: 'invert', reverse: 'reverse', dead: 'dead', toimg: 'image', image: 'image', poll: 'poll', pick: 'pick', flip: 'flip', toss: 'flip', coinflip: 'flip', cointoss: 'flip', flipcoin: 'flip', quote: 'quote', q: 'quote', ship: 'ship', top: 'top', afk: 'afk',
  wyr: 'wyr', horse: 'horse', horses: 'horse', horserace: 'horse', derby: 'horse', penalty: 'penalty', penalties: 'penalty', pen: 'penalty', shootout: 'penalty', lore: 'lore', hangman: 'hangman', hm: 'hangman', coins: 'coins', coin: 'coins', bal: 'coins', balance: 'coins', daily: 'daily', bet: 'bet', beg: 'beg', loan: 'loan', loans: 'loan', borrow: 'loan', duel: 'duel', match: 'match', matches: 'match', matchbet: 'match', matchbets: 'match', lottery: 'lottery', lotto: 'lottery', ticket: 'ticket', tickets: 'ticket', rob: 'rob', rich: 'rich', wins: 'wins', gametop: 'wins', topgames: 'wins', dice: 'dice', roll: 'dice', job: 'job', jobs: 'job', work: 'job', xp: 'xp', exp: 'xp', rank: 'xp', level: 'xp', leaderboard: 'lb', lb: 'lb', leaderboards: 'lb', board: 'lb', flag: 'flag', flags: 'flag', pokeguess: 'whosthat', whosthat: 'whosthat', wtp: 'whosthat', zoom: 'zoom', marry: 'marry', propose: 'marry', divorce: 'divorce', shop: 'shop', store: 'shop', items: 'items', item: 'items', powerups: 'items', closest: 'closest', nearest: 'closest', math: 'math', maths: 'math', scramble: 'scramble', unscramble: 'scramble', jumble: 'scramble', cancel: 'cancel', bomb: 'bomb', fuse: 'bomb', imposter: 'imposter', impostor: 'imposter', undercover: 'imposter', ttt: 'ttt', tictactoe: 'ttt', xo: 'ttt', roulette: 'roulette', russian: 'roulette', russianroulette: 'roulette', rr: 'roulette', crash: 'crash', taboo: 'taboo', banword: 'taboo', bannedword: 'taboo', bounty: 'bounty', bounties: 'bounty', draw: 'draw', sketch: 'draw', skribbl: 'draw', skribble: 'draw', scribble: 'draw', pictionary: 'draw', survive: 'survive', survival: 'survive', disaster: 'survive', rules: 'rules', rule: 'rules', week: 'week', weekly: 'week', bday: 'bday', birthday: 'bday', update: 'update', switchoff: 'switchoff', switchon: 'switchon', money: 'money', log: 'log', statement: 'log', transactions: 'log', vibecode: 'vibecode', vibe: 'vibecode', backup: 'backup', health: 'health', pdf: 'pdf', rename: 'rename', pdfname: 'rename', give: 'give', gift: 'give', stats: 'stats', globalstat: 'globalstat', globalstats: 'globalstat', gstats: 'globalstat', botstats: 'globalstat', shame: 'shame', tomato: 'tomato', tomatoes: 'tomato', wanted: 'wanted', strip: 'strip', photobooth: 'strip', renamepdf: 'rename', compress: 'compress', resize: 'resize', ocr: 'ocr', transcribe: 'transcribe', tldr: 'tldr', summarize: 'tldr', summary: 'tldr', steal: 'steal', snipe: 'snipe', welcome: 'welcome', profile: 'profile', qr: 'qr', poke: 'poke', pokemon: 'poke', stones: 'stones', stone: 'stones', del: 'delete', delete: 'delete', tagall: 'tagall', language: 'language', lang: 'language', setlanguage: 'language', setlang: 'language', ai: 'ai', kiss: 'kiss', hug: 'hug', pat: 'pat', punch: 'punch', kick: 'kick', slap: 'slap', bonk: 'bonk', cuddle: 'cuddle', bite: 'bite', cry: 'cry', blush: 'blush', wave: 'wave', say: 'say', tts: 'say', copify: 'copify', roast: 'roast', catchup: 'catchup', missed: 'catchup', catch: 'catchup', score: 'score', scores: 'score', football: 'score', remind: 'remind', reminder: 'remind', reminders: 'remind', remindme: 'remind', translate: 'translate', tr: 'translate', weather: 'weather', mausam: 'weather', ask: 'ask', ping: 'info', info: 'info', credits: 'credits', credit: 'credits', sources: 'credits', groups: 'groups', group: 'groups', mod: 'mod', portal: 'mod', help: 'help',
  remove: 'remove', add: 'add', warn: 'warn', unwarn: 'unwarn', promote: 'promote', demote: 'demote', mute: 'mute', unmute: 'unmute'
}
/** Commands a group's admins may use even when the owner never registered them. */
export const FOR_ADMINS = new Set(['add', 'remove', 'warn', 'unwarn', 'promote', 'demote', 'mute', 'unmute', 'delete', 'tagall', 'language', 'ai', 'kick', 'welcome', 'cancel'])
/** The ones that do something to people, and don't depend on what the bot said before. */
export const MODERATION = new Set(['add', 'remove', 'warn', 'unwarn', 'promote', 'demote', 'mute', 'unmute'])
/** Commands that can take a while, mostly waiting on another website. */
/** What people type after /lb, and the board it means. */
/** How many people a global board shows. */
const GLOBAL_TOP = 10
const LEADERBOARDS = Object.fromEntries(Object.entries({
  xpTop: 'xp exp rank ranks ranking level levels', stonesTop: 'achievements achievement achievments stones stone stamps stamp badges', rich: 'coins coin money cash rich richest balance',
  bets: 'bets bet betting better betters gamblers gambler gambling betwins', wins: 'wins win games game all', top: 'messages message yap yappers yapper chat talk',
  'game:flag': 'flag flags flagrace', 'game:whosthat': 'pokeguess whosthat wtp', 'game:zoom': 'zoom', 'game:closest': 'closest nearest',
  'game:math': 'math maths', 'game:scramble': 'scramble unscramble jumble', 'game:hangman': 'hangman hm', 
  givers: 'givers giver donors generous', thieves: 'thieves thief robbers robber', losers: 'losers loser lost losses loss lose losing',
  'game:bomb': 'bomb fuse', 'game:imposter': 'imposter impostor undercover', 'game:ttt': 'ttt tictactoe xo', 'game:penalty': 'penalty penalties pen shootout', 'game:horse': 'horse horses horserace derby', 'game:roulette': 'roulette russian russianroulette rr', 'game:crash': 'crash', 'game:draw': 'draw sketch skribbl scribble pictionary', 'game:survive': 'survive survival disaster', 'game:poke': 'poke pokemon'
}).flatMap(([board, words]) => words.split(' ').map(word => [word, board])))
export const DOWNLOADS = new Set(['song', 'flac', 'alac', 'download', 'audio', 'copify', 'score', 'match', 'catchup', 'ask', 'weather'])
/** Commands that make or read something, which can take seconds on a phone. */
const MAKING = new Set(['sticker', 'image', 'steal', 'sound', 'say', 'pdf', 'strip', 'rename', 'compress', 'resize', 'ocr', 'transcribe', 'translate', 'tldr', 'roast', 'qr', 'profile', 'wanted', 'shame', 'tomato', 'invert', 'reverse', 'dead', 'kiss', 'hug', 'pat', 'punch', 'kick', 'slap', 'bonk', 'cuddle', 'bite', 'cry', 'blush', 'wave'])
/**
 * Which line a request waits in. Every chat has a few, and each does one thing at a time, so nobody's /bet waits for a sticker or the AI.
 * Talking and making things share one: "make it a sticker" and "now add a sound" only mean something after what came before.
 */
export const laneOf = command => MODERATION.has(command) ? 'mod' : DOWNLOADS.has(command) ? 'slow' : !command || MAKING.has(command) ? 'talk' : 'quick'
const MAX_DELETE = 20
const MAX_TARGETS = 5
const MAX_PICKED = 10
/** How many seconds /transcribe listens to. */
const MAX_HEARD = 300
/** How many letters /say reads out. */
const MAX_SAID = 500
const MAX_READ = 20_000
const MAX_TRANSLATED = 3000
/** The biggest PDF /ask takes. It travels as text, which makes it a third bigger. */
const MAX_ASKED = 12_000_000
/** Long answers, with a note where they stop. */
const shorten = text => text.length > 4000 ? `${text.slice(0, 4000)}...\n\n${LINES.cutOff}` : text
const LINK = /https?:\/\/[^\s<>"]+/i

/** Reads "/sticker MONDAY" into { name, args }. Null when it isn't one of these commands. */
export function readCommand(prompt) {
  // "/set language hinglish" is what people type before they read the help.
  const [, word, args = ''] = prompt.replace(/^\/set\s+lang(?:uage)?\b/i, '/language').match(/^\/([a-z0-9]+)(?:\s+(.*))?$/is) ?? []
  // "/pdf3" is about the last 3 minutes.
  const [, minutes] = /^pdf(\d{1,3})(?:m|mins?)?$/i.exec(word ?? '') ?? []
  if (minutes) return { name: 'pdf', word: 'pdf', args: `${minutes} min ${args}`.trim() }
  const name = word && Object.hasOwn(ALIASES, word.toLowerCase()) ? ALIASES[word.toLowerCase()] : null
  return name ? { name, word: word.toLowerCase(), args: args.trim() } : null
}

/** The phone number in a text, with its country code, or nothing. Next to it there may be dates, prices and codes. */
export function readNumber(text) {
  if (/^\s*(?:\d{4}[-/.]\d\d?[-/.]\d\d?|\d\d?[-/.]\d\d?[-/.]\d{4})\s*$/.test(text)) return ''
  // When there's nothing but a number, that's the one, however it's spaced. A bare 10 digit mobile number is taken as Indian.
  const only = /^[+\d\s().-]+$/.test(text) ? text.replace(/\D/g, '').replace(/^0+/, '') : ''
  if (/^[6-9]\d{9}$/.test(only)) return `91${only}`
  if (only.length >= 8 && only.length <= 13 && !/^\s*(?:\d{1,4}[.)]?\s+[6-9]\d{9}\s*$|[6-9]\d{9}\s+\d)/.test(text)) return only
  const link = /(?:wa\.me\/|phone=)\+?(\d{8,15})/i.exec(text)?.[1]
  if (link) return link
  const indian = /(?<![\d+@])(?:(?:\+|00)?91[\s-]*|0)?([6-9]\d{4}[\s-]?\d{5})(?!\d)/.exec(text), abroad = /\+(\d(?:[ ().-]{0,2}\d){7,14})(?!\d)/.exec(text)
  if (indian && !(abroad && abroad.index < indian.index)) return `91${indian[1].replace(/\D/g, '')}`
  return abroad?.[1].replace(/\D/g, '') ?? /(?<![\d@+-])(?:00)?([1-9]\d{9,14})(?![\d-])/.exec(text)?.[1] ?? ''
}

/** Everything after a slash that means something somewhere, also what other parts of the bot answer or only the owner may use. */
const KNOWN = [...Object.keys(ALIASES), 'register', 'unregister']
/** What people put behind a joke. That's no command. */
const TONES = new Set('j hj srs gen lh nm neu pos neg jk'.split(' '))

/** Reads "/hangmn stop" into { word, args }, when it looks like a command but isn't one. Null for everything else, like "/r/india" or "/10". */
export function readUnknown(prompt) {
  const [whole, space, word = '', marks, args = ''] = /^\/(\s*)([a-z][a-z0-9_-]*)?([!?.,]*)(?:(?:\s+|(?=@))(.*))?$/is.exec(prompt) ?? [], typed = word.toLowerCase()
  if (!whole || (!word && (marks || args)) || TONES.has(typed) || typed === 'registered' || typed === 'r') return null
  const isKnown = KNOWN.includes(typed)
  // "/ hangman" and "/hangman!" are commands with something in the way. "/ anything else" is just someone writing.
  if (isKnown ? !space && !marks && !/^\/\w+@/.test(prompt) : space && word) return null
  // "/bet50" is short for "/bet 50".
  const [, name = '', number] = /^([a-z]+)(\d+)$/.exec(typed) ?? []
  if (!isKnown && KNOWN.includes(name)) return { word: name, args: `${number} ${args}`.trim() }
  return { word: typed.replace(/[_-]/g, ''), args: args.trim() }
}
/** The lines to suggest for it, with what was typed behind it. */
export function suggestionsFor({ word, args }, isOwner) {
  // A tag is a bare number in here, which nobody wants to read.
  const rest = /@\d{5,}/.test(args) ? '' : args.replace(/[`\s]+/g, ' ').slice(0, 60).trim()
  return (word ? suggest(word, KNOWN, isOwner) : []).map(name => `/${name}${rest && name !== 'help' ? ` ${rest}` : ''}`)
}

/** What to say about an error. The ones written for people have no technical details in them, and anything else gets a plain answer. */
export const inWords = ({ message }) => /^(?:That|Sound search|The downloader) [^/\\]{5,130}\.$/.test(message) ? message.replace(/ Ask for .*$/, '').toLowerCase() : LINES.failed

/** The first letter down, like the rest of what the bot says. */
const lowerFirst = text => String(text).replace(/^(\p{Lu})/u, letter => letter.toLowerCase())
const inOwnWords = ({ message }) => lowerFirst(message)

/** The name of a song and what it is, over the file. */
const songCaption = (song, note = '') => [
  `*${String(song.title || 'song').replace(/[*_~`]/g, '')}*`,
  LINES.songDone([song.artist, song.seconds > 0 && clock(song.seconds), song.label, formatSize(song.bytes)]),
  note
].filter(Boolean).join('\n')

/** The best match without asking the AI: the first result, but originals before remixes nobody asked for. */
const best = (results, kind, query) => {
  const fitting = results.filter(result => result.kind === kind)
  return fitting.find(({ isRight }) => isRight) ?? fitting.find(({ title }) => !isVariant(title, query)) ?? fitting[0]
}

/** Reads "3 man" into { count: 3, what: 'man' }. Without a number it's one person, and "a clown" is just "clown". */
function readPick(args) {
  const [, count, what] = args.replace(/\s+/g, ' ').trim().match(/^(?:(\d+) )?(?:(?:an?|the) )?(.*)$/i)
  return { count: Number(count ?? 1), what: /^\d*$/.test(what) ? '' : what.slice(0, 60).trim() }
}

/** Runs a slash command. None of these use the AI. */
export async function runCommand({ command: { name, word = name, args }, request, chatId, send, chat, load, findVisual, makeSticker, sendPost, sendPoll, search, fetchSound, fetchTrack = downloadTrack, fetchPost, mode, state, activity, coins, hangman, flags, wyr, lore, bomb, pokeGuess, pokeZoom, people, closest, math, scramble, photos, poke, stones, dice, jobs = null, lottery, duels, matchBets, imposter, ttt, penalty, horse, roulette, crash, taboo, bounties, sketch, survive, usage, waits, pageLink, judgeQuote, readText, transcribe, summarize, speak, roast, catchUp, translate, askAbout, reminders = null, weather = weatherIn, scores = footballScores, upload = copify, fetchReaction = fetchAnimeGif, postSticker, changeSticker, presentable = text => text }) {
  const { attachments, quotedText, isOwner, sender, quotedKey, quotedAuthor = [], targets = [], allowed = true } = request
  // Someone who may not use the bot gets no answer at all, unless they turn out to be an admin here.
  if (!allowed && !(await chat.group()).isAdmin(sender)) return
  usage?.ran(name, sender)
  if (sender?.length) stones?.mark?.(chatId, sender, request.name, 'commands')

  const say = text => send({ text })
  /** Runs something slow and remembers how long it took, when it worked. */
  const clocked = async (kind, work) => {
    const began = Date.now()
    await work()
    waits?.took(kind, Date.now() - began)
  }
  const link = (args.match(LINK) ?? quotedText.match(LINK))?.[0]
  const sendAudio = async (data, max) => send({ audio: await toOpus(data, { max }), mimetype: 'audio/ogg; codecs=opus', ptt: false })

  /** Runs a mod command after every check: an admin or the owner asked, it's a group, the bot is an admin, and the targets are fair game. */
  const moderate = async ({ needsTargets = true, sparesAdmins = false }, act) => {
    if (!chat.isGroup) return say(LINES.groupsOnly)
    const group = await chat.group({ isFresh: true })
    if (!isOwner && !group.isAdmin(sender)) return say(LINES.adminsOnly)
    // Only the tags right behind the command. Later ones are part of the reason, and without any it's about the message it replies to.
    const tagged = args.match(/^(?:@\w+|[\s,&+]|and\b|aur\b)+/i)?.[0].match(/(?<=@)\w+/g) ?? [], named = targets.filter(id => tagged.includes(id.split('@')[0]))
    const about = named.length || args.startsWith('@') ? named : targets.length && quotedKey && !quotedKey.fromMe ? quotedAuthor : targets
    if (needsTargets && !about.length) return say(LINES.modWho(word))
    if (about.length > MAX_TARGETS && needsTargets) return say(LINES.tooMany)
    if (!group.botIsAdmin) return say(LINES.needAdminMod)
    if (!needsTargets) return act()
    for (const id of about) {
      const member = group.find(id)
      const text = !member ? LINES.notHere(tag(id)) : (!isOwner || sparesAdmins) && group.isBoss(id) ? LINES.notTheBoss : sparesAdmins && group.isAdmin([id]) ? LINES.isAdmin(tag(id)) : await act(member, tag(id), group.people?.find(ids => ids.includes(member)) ?? [member])
      await send({ text, mentions: [id] })
    }
  }
  const change = (action, line) => async (member, who) => await chat.changeMember(member, action) === '200' ? line(who) : LINES.refused(who)

  const commands = {
    ...funCommands({ request, args, chatId, send, say, chat, state, activity, coins, judgeQuote, postSticker, stones, mark: stones?.mark }),
    ...playCommands({ request, args, chatId, send, say, chat, activity, coins, hangman, flags, wyr, bomb, pokeGuess, pokeZoom, closest, math, scramble, stones, lottery, duels, matchBets, imposter, ttt, penalty, horse, roulette, crash, taboo, bounties, sketch, survive, poke, mark: stones?.mark }),
    ...loreCommands({ request, args, chatId, say, chat, activity, lore, judgeQuote }),
    ...bombCommands({ request, args, chatId, say, chat, bomb, otherGame: name => runningGame({ hangman, flags, pokeGuess, pokeZoom, closest, math, scramble, wyr, bomb, imposter, ttt, penalty, horse, roulette, crash, sketch, survive }, chatId, name) }),
    ...birthdayCommands({ request, args, chatId, send, say, chat, activity, people }),
    ...remindCommands({ request, args, word, chatId, say, send, chat, reminders }),
    ...marryCommands({ request, args, chatId, send, say, chat, activity, coins, people }),
    ...shopCommands({ request, args, chatId, send, say, coins, people, judgeQuote }),
    ...itemCommands({ request, args, chatId, say, coins }),
    ...pokeCommands({ request, args, chatId, send, say, chat, poke }),
    remove: () => moderate({ sparesAdmins: true }, async (member, who, ids) => {
      if (await chat.changeMember(member, 'remove') !== '200') return LINES.refused(who)
      state.clearWarnings(chatId, ids)
      return LINES.kicked(who)
    }),
    add: () => moderate({ needsTargets: false }, async () => {
      const number = readNumber(args || request.quotedNumbers?.[0] || quotedText)
      if (!number) return say(LINES.addHow)
      const person = await chat.findNumber(number)
      if (!person) return say(LINES.notOnWhatsApp)
      const status = await chat.changeMember(person, 'add')
      await say((LINES.added[status] ?? LINES.added.other)(`+${number}`))
    }),
    // A third warning never kicks by itself. That stays a person's call.
    warn: () => moderate({ sparesAdmins: true }, async (member, who, ids) => LINES.warned(who, state.warn(chatId, ids))),
    unwarn: () => moderate({}, async (member, who, ids) => { state.clearWarnings(chatId, ids); return LINES.unwarned(who) }),
    promote: () => moderate({}, change('promote', LINES.promoted)),
    demote: () => moderate({}, change('demote', LINES.demoted)),
    mute: () => moderate({ needsTargets: false }, async () => { await chat.setMuted(true); await say(LINES.muted) }),
    unmute: () => moderate({ needsTargets: false }, async () => { await chat.setMuted(false); await say(LINES.unmuted) }),
    async sticker() {
      if (!findVisual()) return say(LINES.noPicture)
      await makeSticker({ source: 'attached', caption: args, sound: 'none' })
      stones?.mark(chatId, sender, request.name, 'stickers')
    },
    invert: () => effect('invert'),
    reverse: () => effect('reverse'),
    dead: () => effect('dead'),
    async download() {
      if (!link) return say(LINES.noLink)
      await clocked('download', async () => {
        if (waits) await say(LINES.fetching(waits.usual('download')))
        await sendPost({ url: link })
      })
    },
    async audio() {
      const heard = attachments.find(item => item.kind === 'audio' || item.kind === 'video' || (item.kind === 'document' && isAudioDocument(item)))
      if (!heard && !link) return say(LINES.noAudio)
      // A file that's already here is quick. Only a link is worth a note and a time.
      const began = Date.now()
      if (!heard && waits) await say(LINES.fetching(waits.usual('audio')))
      const data = heard ? await load(heard) : (await fetchPost(link)).find(({ kind }) => kind === 'video')?.data
      if (!data) return say(LINES.noAudio)
      await sendAudio(data, 180)
      if (!heard) waits?.took('audio', Date.now() - began)
    },
    /** The whole song as an mp3, from the lossless sources first and YouTube after. */
    async song() {
      if (!config.songs) return say(LINES.inDevelopment)
      const asked = (args || quotedText).trim()
      if (!asked) return say(LINES.songHow)
      let said = false
      const began = Date.now()
      try {
        const song = await fetchTrack(asked, {
          format: 'mp3',
          onFound: async ({ title }) => { said = true; await say(LINES.songGetting(title || asked, waits?.usual('song'))) }
        })
        await send({ audio: song.data, mimetype: song.mimetype, ptt: false, ...(song.seconds > 0 && { seconds: Math.max(1, Math.round(song.seconds)) }) }, { quote: !said })
        waits?.took('song', Date.now() - began)
        stones?.mark(chatId, sender, request.name, 'songs')
      } catch (error) {
        if (!(error instanceof SongError)) throw error
        if (error.tooBig) return say(LINES.songTooBig('over 80 MB'))
        await say(inOwnWords(error))
      }
    },
    /** The same song as a flac, or as an mp3 that says it isn't one when no lossless source has it. */
    async flac() {
      if (!config.songs) return say(LINES.inDevelopment)
      const asked = (args || quotedText).trim()
      if (!asked) return say(LINES.flacHow)
      let said = false
      const began = Date.now()
      // One that came off the disk was quick only because someone had just asked for it.
      const timed = song => { if (!song.cached) waits?.took('flac', Date.now() - began) }
      try {
        const song = await fetchTrack(asked, {
          format: 'flac',
          onFound: async ({ title }) => { said = true; await say(LINES.flacGetting(title || asked, waits?.usual('flac'))) }
        })
        if (song.fallback) {
          await say(LINES.flacMp3(song.fallback))
          await send({ audio: song.data, mimetype: song.mimetype, ptt: false, ...(song.seconds > 0 && { seconds: Math.max(1, Math.round(song.seconds)) }) }, { quote: false })
          stones?.mark(chatId, sender, request.name, 'songs')
          return timed(song)
        }
        await send({ document: song.data, fileName: songFileName(song), mimetype: song.mimetype, caption: songCaption(song, song.ext === 'flac' ? '' : LINES.flacAac) }, { quote: !said })
        timed(song)
        stones?.mark(chatId, sender, request.name, 'songs')
      } catch (error) {
        if (!(error instanceof SongError)) throw error
        await say(error.noMp3 ? LINES.flacNothing(error, lowerFirst(error.noMp3)) : inOwnWords(error))
      }
    },
    /** A flac as alac, for iPhones and Apple Music: the one it replies to or comes with, or a song by its name. Every sample stays the same. */
    async alac() {
      const file = attachments.find(item => item.kind === 'audio' || (item.kind === 'document' && isAudioDocument(item)))
      const sendAlac = async (flac, about, options) => {
        const data = await toAlac(flac), { rate, bits, seconds, tags } = flacInfo(flac)
        if (data.length > MAX_BYTES) return say(LINES.songTooBig(formatSize(data.length)))
        const song = { title: tags.title || about.title, artist: tags.artist || about.artist, seconds, label: `ALAC ${bits}-bit/${Math.round(rate / 100) / 10} kHz`, bytes: data.length, ext: 'm4a' }
        await send({ document: data, fileName: about.fileName ?? songFileName(song), mimetype: 'audio/mp4', caption: songCaption(song, LINES.alacSame) }, options)
      }
      if (file) {
        if (file.bytes > MAX_BYTES) return say(LINES.songTooBig(formatSize(file.bytes)))
        const flac = await load(file)
        if (!flacInfo(flac)?.rate) return say(LINES.alacNotFlac)
        const name = (file.fileName ?? '').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').trim().slice(0, 120)
        return sendAlac(flac, { title: name, ...(name && { fileName: `${name}.m4a` }) })
      }
      const asked = (args || quotedText).trim()
      if (!asked) return say(LINES.alacHow)
      if (!config.songs) return say(LINES.inDevelopment)
      let said = false
      const began = Date.now()
      try {
        const song = await fetchTrack(asked, {
          format: 'flac',
          onFound: async ({ title }) => { said = true; await say(LINES.alacGetting(title || asked, waits?.usual('alac'))) }
        })
        // An mp3 in an alac file would only look lossless.
        if (song.fallback || song.ext !== 'flac') return say(LINES.alacNone)
        await sendAlac(song.data, song, { quote: !said })
        if (!song.cached) waits?.took('alac', Date.now() - began)
        stones?.mark(chatId, sender, request.name, 'songs')
      } catch (error) {
        if (!(error instanceof SongError)) throw error
        await say(error.noMp3 ? LINES.alacNone : inOwnWords(error))
      }
    },
    /** Photos sent in the last 10 minutes, or the one it replies to. The rest of the message names the file. */
    async pdf() {
      const person = personOf(sender)
      const quoted = quotedKey && attachments.find(({ kind }) => kind === 'image')
      if (/^(?:cancel|stop)$/i.test(args)) {
        photos.used(chatId, person, photos.of(chatId, person, MAX_MINUTES))
        return say(LINES.pdfCancelled)
      }
      const [, amount, title = ''] = /^(\d{1,3})(?:\s*(?:m|mins?|minutes?)\b\s*(.*))?$/is.exec(args) ?? [], minutes = amount && Math.min(MAX_MINUTES, Math.max(1, Number(amount)))
      const pictures = quoted ? [quoted] : photos.of(chatId, person, minutes)
      if (!pictures.length) {
        if (minutes) return say(LINES.pdfNone(minutes))
        photos.collect(chatId, person)
        return say(LINES.pdfHow)
      }
      const name = cleanPdfName(minutes ? title : /^done$/i.test(args) ? '' : args) || 'photos'
      const document = await makePdf(pictures.map(picture => () => load(picture)), name)
      if (!quoted) photos.used(chatId, person, pictures)
      await send({ document, fileName: `${name}.pdf`, mimetype: 'application/pdf', caption: LINES.pdfDone(pictures.length) })
    },
    /** The last photos someone sent, as a photo booth strip. */
    async strip() {
      const person = personOf(sender)
      let pictures = photos.of(chatId, person, MAX_MINUTES).slice(-STRIP)
      if (!pictures.length) pictures = attachments.filter(({ kind }) => kind === 'image').slice(0, 1)
      if (!pictures.length) {
        photos.collect(chatId, person)
        return say(LINES.stripHow)
      }
      const loaded = []
      for (const picture of pictures) loaded.push(await load(picture))
      const date = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
      const image = await renderStrip({ photos: loaded, caption: args || date })
      // They stay usable for a /pdf, the collecting is just over.
      photos.used(chatId, person, [])
      await send({ image })
    },
    /** Sends back a PDF with a new filename, without touching what's inside. */
    async rename() {
      const pdf = attachments.find(item => item.kind === 'document' && isPdfDocument(item))
      if (!pdf) return say(LINES.renameHow)
      const name = cleanPdfName(args)
      if (!name) return say(LINES.renameName)
      const document = await load(pdf)
      await send({ document, fileName: `${name}.pdf`, mimetype: 'application/pdf' })
    },
    /** Shrinks embedded JPEGs in a PDF, or compresses a photo as a JPEG document. */
    async compress() {
      const pdf = attachments.find(item => item.kind === 'document' && isPdfDocument(item))
      if (pdf) {
        const result = await compressPdf(await load(pdf))
        if (result.reason === 'locked') return say(LINES.compressLocked)
        if (result.reason === 'alreadySmall') return say(LINES.compressSmall)
        const base = cleanPdfName(pdf.fileName) || 'compressed'
        return send({ document: result.data, fileName: `${base}.pdf`, mimetype: 'application/pdf', caption: `${formatSize(result.bytes)} (was ${formatSize(result.originalBytes)})` })
      }
      const pic = attachments.find(({ kind }) => kind === 'image')
      if (!pic) return say(LINES.compressHow)
      const result = await resizeImage(await load(pic), { maxSide: 1600 }, { quality: 72 })
      if (result.bytes >= result.originalBytes * 0.95) return say(LINES.compressSmall)
      await send({ document: result.data, fileName: 'compressed.jpg', mimetype: 'image/jpeg', caption: `${result.width}×${result.height} · ${formatSize(result.bytes)} (was ${formatSize(result.originalBytes)})` })
    },
    /** Resizes a photo to dimensions (800x600 / 1080) or a target file size (200kb / 1mb). */
    async resize() {
      const pic = attachments.find(({ kind }) => kind === 'image' || kind === 'sticker')
      if (!pic) return say(LINES.resizeHow)
      const spec = parseResize(args)
      if (!spec) return say(LINES.resizeBad)
      const photo = await load(pic)
      if (photo.length <= spec.targetBytes) return say(LINES.resizeFits(formatSize(photo.length)))
      const result = await resizeImage(photo, spec), isOver = result.bytes > spec.targetBytes
      await send({ document: result.data, fileName: 'resized.jpg', mimetype: 'image/jpeg', caption: `${result.width}×${result.height} · ${formatSize(result.bytes)} (was ${formatSize(result.originalBytes)})${isOver ? `\n${LINES.resizeLeast}` : ''}` })
    },
    /** Reads visible text out of a photo or sticker. */
    async ocr() {
      const pic = attachments.find(({ kind }) => kind === 'image' || kind === 'sticker')
      if (!pic) return say(LINES.ocrHow)
      const image = await toModelImage(await load(pic))
      const text = (await readText({ image, mimeType: 'image/jpeg' }))?.trim()
      await say(text ? shorten(text) : LINES.ocrEmpty)
    },
    /** Decodes a QR code from a photo or sticker. */
    /** Turns a voice note, audio file, or video into text. */
    async transcribe() {
      const heard = attachments.find(item => item.kind === 'audio' || item.kind === 'video' || (item.kind === 'document' && isAudioDocument(item)))
      if (!heard) return say(LINES.transcribeHow)
      const audio = await toOpus(await load(heard), { max: MAX_HEARD })
      const text = (await transcribe({ audio }))?.trim()
      const { seconds } = heard.message?.audioMessage ?? heard.message?.videoMessage ?? {}
      await say(text ? `${shorten(text)}${seconds > MAX_HEARD ? `\n\n${LINES.transcribePart}` : ''}` : LINES.transcribeEmpty)
    },
    async qr() {
      const text = args || quotedText.trim()
      if (!text) return say(LINES.qrHow)
      if (Buffer.byteLength(text) > MAX_QR_BYTES) return say(LINES.qrLong)
      await send({ image: await qrPicture(text) })
    },
    sound: findAndSend,
    async image() {
      const sticker = attachments.find(({ kind }) => kind === 'sticker')
      if (!sticker) return say(LINES.noSticker)
      await send({ image: await toPicture(await load(sticker)) })
    },
    async poll() {
      const [question, ...options] = args.split('|').map(part => part.trim()).filter(Boolean)
      if (new Set(options).size < 2) return say(LINES.pollHow)
      if (new Set(options).size > 12) return say(LINES.pollMax)
      await sendPoll({ question, options })
    },
    flip: () => say(LINES.flipped(randomInt(2) === 0)),
    async pick() {
      if (!chat.isGroup) return say(LINES.groupsOnly)
      const { count, what } = readPick(args)
      if (!what || !count) return say(LINES.pickHow)
      if (count > MAX_PICKED) return say(LINES.pickMax(MAX_PICKED))
      const picked = pickRandom((await chat.group()).members, count)
      if (!picked.length) return say(LINES.pickNobody)
      const tags = picked.map(tag)
      const who = tags.length > 1 ? `${tags.slice(0, -1).join(', ')} and ${tags.at(-1)}` : tags[0]
      const lines = picked.length > 1 ? LINES.pickedMany : LINES.pickedOne
      await send({ text: oneOf(lines)({ count: picked.length, what, who }), mentions: [...picked, ...targets] })
    },
    async delete() {
      const count = Math.min(Number(args.match(/^\d+$/)?.[0] ?? 0), MAX_DELETE)
      if (count) {
        const keys = chat.lastSent(count)
        if (!keys.length) return say(LINES.nothingToDelete)
        for (const key of keys) await chat.remove(key)
        return
      }
      if (!quotedKey) return say(LINES.deleteHow)
      if (quotedKey.fromMe) return chat.remove(quotedKey)
      if (!chat.isGroup) return say(LINES.deleteOnlyMine)
      // Anyone who may use the bot can remove what it said. Other people's messages take a real admin.
      const group = await chat.group()
      if (!isOwner && !group.isAdmin(sender)) return say(LINES.deleteNotAllowed)
      if (!group.botIsAdmin) return say(LINES.needAdmin)
      await chat.remove(quotedKey)
    },
    async tagall() {
      if (!chat.isGroup) return say(LINES.groupsOnly)
      if (!isOwner && !(await chat.group()).isAdmin(sender)) return say(LINES.adminsOnly)
      // WhatsApp's own @all: one tag that notifies everyone, instead of a wall of names.
      await send({ text: args ? `@all ${args}` : '@all', mentionAll: true, ...(targets.length && { mentions: targets }) })
    },
    /** Anyone can choose for their own private chat. In a group it changes things for everyone, so it takes an admin. */
    async language() {
      if (!args) return say(LINES.languageNow(state.languageOf(chatId)))
      if (chat.isGroup && !isOwner && !(await chat.group()).isAdmin(sender)) return say(LINES.adminsOnly)
      const wanted = args.replace(/^(?:to|=)\s*/i, '').toLowerCase()
      const language = /^(?:off|reset|default|remove|none)$/.test(wanted) ? 'english' : wanted
      if (!Object.hasOwn(LINES.languageSet, language)) return say(LINES.languageHow)
      state.setLanguage(chatId, language)
      await say(LINES.languageSet[language])
    },
    /** Sends an anime reaction looping GIF tagging both people (requires weeb mode). */
    kiss: () => reactAnime('kiss'),
    hug: () => reactAnime('hug'),
    pat: () => reactAnime('pat'),
    punch: () => reactAnime('punch'),
    kick: () => reactAnime('kick'),
    slap: () => reactAnime('slap'),
    bonk: () => reactAnime('bonk'),
    cuddle: () => reactAnime('cuddle'),
    bite: () => reactAnime('bite'),
    cry: () => reactAnime('cry'),
    blush: () => reactAnime('blush'),
    wave: () => reactAnime('wave'),
    /** Puts the replied-to message on Copify and gives its code and a QR code to scan. */
    async copify() {
      const { copy } = request
      if (!copy) return say(LINES.copifyHow)
      const { media, text } = copy
      // Said before anything is downloaded.
      if (media?.bytes > MAX_COPY_BYTES) return say(LINES.copifyBig)
      let made
      try {
        made = await upload(media ? { data: await load(media), kind: media.kind, mimetype: media.mimetype, fileName: media.fileName } : { text })
      } catch (error) {
        if (!(error instanceof CopifyError)) throw error
        return say(error.message)
      }
      await send({ image: await qrPicture(made.link), caption: LINES.copified(made) })
    },
    /** The words, or the message it replies to, as a voice note. */
    async say() {
      const text = (args || quotedText).trim()
      if (!text) return say(LINES.sayHow)
      if (text.length > MAX_SAID) return say(LINES.sayLong(MAX_SAID))
      const spoken = await speak({ text })
      await send({ audio: await toOpus(spoken, { max: 90 }), mimetype: 'audio/ogg; codecs=opus', ptt: true })
    },
    async roast() {
      if (!targets.length && request.tagsMe) return say(LINES.roastMe)
      const targetId = targets[0] ?? (quotedKey && !quotedKey.fromMe ? quotedAuthor[0] : null) ?? sender[0]
      if (!targetId) return say(LINES.failed)
      const people = chat.isGroup ? (await chat.group()).people ?? [] : [sender]
      const ids = people.find(each => each.includes(targetId)) ?? [targetId]
      const ranking = chat.isGroup ? activity.ranking(chatId, people) : []
      const place = ranking.findIndex(each => each.ids.includes(targetId))
      const facts = {
        coins: coins.balance(chatId, ids),
        ...(place >= 0 && { messagesInThisGroup: ranking[place].count, rankByMessages: `${place + 1} of ${ranking.length}` })
      }
      // What was typed besides the tags, or else the message it replies to.
      const about = (args.replace(/@\w+/g, '').trim() || quotedText.trim()).slice(0, 300)
      const line = (await roast({ facts, about, language: mode.language })).slice(0, 500)
      if (!line) return say(LINES.failed)
      await send({ text: `${tag(targetId)} ${presentable(line)}`, mentions: [targetId] })
    },
    /** What someone missed in the group since they last wrote, in a few lines. */
    async catchup() {
      if (!chat.isGroup) return say(LINES.groupsOnly)
      const asked = readAsked(args)
      if (asked.bad) return say(LINES.catchupHow)
      const { missed, since, isAll } = missedOf({ messages: chat.messages(), sender, asked })
      if (missed.length < FEWEST) return say(!missed.length && isAll ? LINES.catchupNone : LINES.catchupFew(missed.length))
      const nameOf = ids => activity.nameOf(chatId, ids) || people?.nameOf(ids) || ''
      const summary = (await catchUp({ chat: chatLines({ missed, nameOf, sender }), language: mode.language }))?.trim()
      if (!summary) return say(LINES.failed)
      await say(`${LINES.catchupTitle(missed.length, agoOf(since))}\n${presentable(summary).slice(0, 3000)}`)
    },
    /** Higher or lower with a die, once a day. Moves are usually just texted, but /dice h works too. */
    async dice() {
      if (!chat.isGroup) return say(LINES.groupsOnly)
      if (!dice) return say(LINES.inDevelopment)
      const { people: members = [] } = await chat.group(), me = members.find(ids => ids.some(id => sender.includes(id))) ?? sender
      if (args && dice.isMove(chatId, me, args)) return say(dice.move(chatId, me, args))
      await say(dice.start(chatId, me, request.name))
    },
    /** A small task for coins, every few minutes. Answers are usually just texted, but /job 42 works too. */
    async job() {
      if (!chat.isGroup) return say(LINES.groupsOnly)
      if (!jobs) return say(LINES.inDevelopment)
      const { people: members = [] } = await chat.group(), me = members.find(ids => ids.some(id => sender.includes(id))) ?? sender
      if (args && jobs.isMove(chatId, me, args)) return say(jobs.move(chatId, me, args).text ?? LINES.jobWrong)
      await say(jobs.start(chatId, me, request.name))
    },
    /** Football scores: everything on now, one league, or one team. */
    async score() {
      const asked = args.trim().slice(0, 40)
      let found
      try {
        found = await scores(asked)
      } catch (error) {
        console.error('Football scores:', error.message)
        return say(LINES.scoreDown)
      }
      await say(found ? `⚽ ${found}` : LINES.scoreNone(asked.replace(/[*_~`]/g, '')))
    },
    /** The weather in one place, now and until tomorrow. */
    async weather() {
      const place = readPlace(args)
      if (!place) return say(LINES.weatherHow)
      let found
      try {
        found = await weather(place)
      } catch (error) {
        console.error('Weather:', error.message)
        return say(LINES.weatherDown)
      }
      await say(found ?? LINES.weatherNone(place))
    },
    /** The message it replies to, or what's typed behind it, in another language. */
    async translate() {
      const asked = readTranslation(args), text = asked.text || quotedText.trim()
      if (!text) return say(LINES.translateHow)
      if (text.length > MAX_TRANSLATED) return say(LINES.translateLong(MAX_TRANSLATED))
      await say((await translate({ text, to: asked.to })).slice(0, 6000) || LINES.failed)
    },
    /** Answers a question about a photo, a PDF or a message someone replies to. */
    async ask() {
      const about = attachments.find(item => item.kind === 'image' || item.kind === 'sticker' || (item.kind === 'document' && isPdfDocument(item)))
      const text = about ? '' : quotedText.trim()
      if (!about && !text) return say(LINES.askHow)
      // It would be good at naming a drawing that's up.
      if (about && about.kind !== 'document' && sketch?.asksForHelp(chatId, 'picture')) return say(LINES.raceNoHelp)
      const question = args.slice(0, 1000) || 'If there are questions or problems in it, answer them. Otherwise explain what it is and what matters in it.'
      let file = null
      if (about?.kind === 'document') {
        if (about.bytes > MAX_ASKED) return say(LINES.askBig(formatSize(MAX_ASKED)))
        const data = await load(about)
        if (/\/Encrypt\s+\d+ \d+ R/.test(data.toString('latin1'))) return say(LINES.askLocked)
        file = { type: 'document', mime_type: 'application/pdf', data: data.toString('base64') }
      } else if (about) file = { type: 'image', mime_type: 'image/jpeg', data: (await toModelImage(await load(about))).toString('base64') }
      let answer
      try {
        answer = await askAbout({ question, file, text: text.slice(0, MAX_READ), language: mode.language })
      } catch (error) {
        if (!file || (error.status ?? error.statusCode) !== 400) throw error
        console.error('/ask:', error.message)
        return say(LINES.askCant)
      }
      await say(answer ? shorten(presentable(answer)) : LINES.failed)
    },
    /** Summarizes a replied-to or pasted long message into 3-5 bullet points. */
    async tldr() {
      const text = (quotedText.trim() || args).trim()
      if (!text) return say(LINES.tldrHow)
      if (text.length < 40) return say(LINES.tldrShort)
      const summary = (await summarize({ text: text.slice(0, MAX_READ) }))?.trim()
      await say(summary ? `${presentable(summary).slice(0, 4000)}${text.length > MAX_READ ? `\n\n${LINES.tldrPart}` : ''}` : LINES.failed)
    },
    /** Re-packs a sticker with a custom pack and author name. */
    async steal() {
      const sticker = attachments.find(({ kind }) => kind === 'sticker')
      if (!sticker) return say(LINES.stealHow)
      const data = await load(sticker)
      // Some of WhatsApp's own ones that move are something else entirely.
      if (data.toString('latin1', 8, 12) !== 'WEBP') return say(LINES.stealCant)
      const [rawPack = '', rawMaker] = args.split('|').map(part => part.trim())
      const pack = (rawPack || config.sticker.pack).slice(0, 40)
      const maker = (rawMaker !== undefined ? rawMaker : config.sticker.maker).slice(0, 40)
      await send({ sticker: labelSticker(data, { pack, maker }) })
    },
    /** Brings back the last deleted text message in this group (from memory only). */
    async snipe() {
      if (!chat.isGroup) return say(LINES.groupsOnly)
      const gone = chat.lastDeleted?.()
      if (!gone?.text) return say(LINES.snipeNone)
      const author = gone.ids?.[0]
      const ago = duration(Math.max(0, Math.round((Date.now() - (gone.deletedAt ?? gone.at)) / 1000)))
      const caption = `${author ? tag(author) : 'someone'} deleted (${ago} ago):\n${gone.text.slice(0, 2000)}`
      await send({ text: caption, mentions: author ? [author] : [] })
    },
    /** Configures per-group welcome message when new members join. */
    async welcome() {
      if (!chat.isGroup) return say(LINES.groupsOnly)
      const current = state.welcomeOf(chatId)
      const raw = args.trim()
      if (!raw || /^status$/i.test(raw)) return say(LINES.welcomeStatus(current))
      if (!isOwner && !(await chat.group()).isAdmin(sender)) return say(LINES.adminsOnly)
      if (/^(?:off|disable|no|stop)$/i.test(raw)) { state.setWelcome(chatId, { on: false }); return say(LINES.welcomeOff) }
      if (/^(?:on|enable|yes|start)$/i.test(raw)) { state.setWelcome(chatId, { on: true }); return say(LINES.welcomeOn(current.text)) }
      const written = /\/welcome\s+([\s\S]+)$/i.exec(request.raw ?? '')?.[1].trim() || raw
      state.setWelcome(chatId, { on: true, text: written.slice(0, 400) })
      await say(LINES.welcomeSaved)
    },
    /** Someone's card. It's the same one in every group. */
    async profile() {
      if (!targets.length && request.tagsMe) return say(LINES.profileMe)
      const targetId = targets[0] ?? sender[0]
      if (!targetId) return say(LINES.failed)
      const members = chat.isGroup ? (await chat.group()).people ?? [] : [sender]
      const idsOf = id => members.find(ids => ids.includes(id)), whoIds = idsOf(targetId) ?? [targetId]
      const photoOf = id => chat.photoOf?.(id, { isBig: true }).catch(() => null) ?? null
      const name = activity.nameOf?.(chatId, whoIds) || (sender.includes(targetId) && request.name) || people.nameOf(whoIds)
      const balance = coins.balance(chatId, whoIds), { rank, people: players } = coins.standing(whoIds)
      const all = stones?.of(whoIds) ?? [], earned = all.filter(({ has }) => has).length
      const messages = activity.everywhere?.(whoIds) ?? 0, spouse = chat.isGroup ? people.spouseOf(chatId, whoIds, members) : null
      const [avatar, theirs] = await Promise.all([photoOf(targetId), spouse && photoOf(spouse.ids[0])])
      const xp = stones?.everyone ? standingOf({ stones, poke }, whoIds) : null
      const image = await renderProfileCard({
        name, line: LINES.profileLine({ messages, coins: balance, rank, people: players, stones: earned }), coins: balance, coinRank: rank,
        stones: earned, totalStones: all.length || undefined, messages, caught: poke?.progress(whoIds).dex ?? 0, stamps: stones?.recent?.(whoIds, 3) ?? null, avatar,
        xp: xp && { total: xp.total, rank: xp.rank.name, emoji: xp.rank.emoji },
        spouse: spouse && { name: (idsOf(spouse.ids[0]) && activity.nameOf?.(chatId, spouse.ids)) || spouse.name || 'someone', avatar: theirs }, ...people.lookOf(whoIds)
      })
      const page = pageLink && stones?.pageOf ? LINES.profilePage(pageLink(stones.pageOf(whoIds, name))) : null
      await send({ image, caption: [`${tag(targetId)}'s profile`, xp && LINES.xpShort(xp), page].filter(Boolean).join('\n'), mentions: [targetId] })
    },
    /** Someone on a wanted poster. The reward is what they have, and no coins move. */
    async wanted() {
      if (!chat.isGroup) return say(LINES.groupsOnly)
      if (!targets.length && request.tagsMe) return say(LINES.wantedMe)
      // A reply without a tag means whoever wrote that message.
      const targetId = targets[0] ?? (quotedKey && !quotedKey.fromMe ? quotedAuthor[0] : null) ?? sender[0]
      const members = (await chat.group()).people ?? [], whoIds = members.find(ids => ids.includes(targetId)) ?? [targetId]
      const who = activity.nameOf?.(chatId, whoIds) || (sender.includes(targetId) && request.name) || people.nameOf(whoIds)
      const crime = oneOf(LINES.crimes), bounty = coins.balance(chatId, whoIds)
      await send(await pictured({ text: LINES.wanted(tag(targetId), crime, bounty), mentions: [targetId] }, chat.draw, { kind: 'wanted', ids: [targetId], names: [who], crime, bounty }))
    },
    /** Someone's rank, and what they did with the bot to get there. */
    async xp() {
      if (/^(?:ranks|list|all)$/i.test(args.trim())) return say(LINES.xpRanks(RANKS))
      if (!stones?.everyone) return say(LINES.failed)
      const targetId = targets[0] ?? sender[0]
      if (!targetId) return say(LINES.failed)
      const members = chat.isGroup ? (await chat.group()).people ?? [] : [sender]
      const standing = standingOf({ stones, poke }, members.find(ids => ids.includes(targetId)) ?? [targetId])
      await send({ text: LINES.xp(tag(targetId), standing), mentions: [targetId] })
    },
    async ai() {
      const wanted = args.replace(/^(?:chat\s+)?(?:to|=)?\s*/i, '').trim().toLowerCase()
      if (!wanted || wanted === 'status') return say(LINES.aiStatus(state.isAiOn(chatId)))
      if (chat.isGroup && !isOwner && !(await chat.group()).isAdmin(sender)) return say(LINES.adminsOnly)
      if (/^(?:on|enable|yes|start)$/.test(wanted)) { state.setAi(chatId, true); return say(LINES.aiOn) }
      if (/^(?:off|disable|no|stop)$/.test(wanted)) { state.setAi(chatId, false); return say(LINES.aiOff) }
      return say(LINES.aiHow)
    },
    async info() {
      const group = chat.isGroup ? await chat.group() : null
      await say(LINES.info({ ...mode, isGroup: chat.isGroup, isAdmin: group?.botIsAdmin, uptime: duration(process.uptime()) }))
    },
    credits: () => say(LINES.credits),
    /** The whole bot in numbers. Anyone may see it, so there are no names of people or groups in it. */
    async globalstat() {
      if (!usage) return say(LINES.failed)
      const played = stones?.totals() ?? { active: [] }, money = coins.totals()
      const all = usage.totals([...played.active, ...money.active, ...poke?.players() ?? []])
      const rows = LINES.globalRows({ ...all, ...played, coins: money.coins, groups: state.groups?.().length ?? 0 })
      await send(await pictured({ text: LINES.globalStat(rows, all) }, chat.draw, { kind: 'sheet', ids: [chat.me?.[0]], names: [chat.botName ?? 'me'], title: 'global stats', rows: rows.slice(0, 6) }))
    },
    update: () => forOwner(() => chat.update(say)),
    // The owner's are answered before they get here, see power.js.
    switchoff: () => say(LINES.ownerOnly),
    switchon: () => say(LINES.ownerOnly),
    backup: () => forOwner(() => chat.sendBackup()),
    /** This ends up as code on the owner's computer, so it takes their own number: not an admin, and not something the bot itself was made to say. */
    async vibecode() {
      if (!chat.isBoss) return say(LINES.ownerOnly)
      if (!args) return say(LINES.vibeHow)
      return say(await chat.vibecode(args))
    },
    /** A link into the mod page that nobody else can use up. */
    mod: () => forOwner(() => { const link = chat.modLink?.(); return say(link ? LINES.portalLink(link) : LINES.portalOff) }),
    groups: () => forOwner(() => runGroups({ args, raw: request.raw, state, activity, chat, say })),
    health: () => forOwner(async () => {
      await say(LINES.healthWait)
      await say(await chat.health())
    })
  }

  /** Another version of the sticker it replies to. */
  async function effect(which) {
    try {
      if (!await changeSticker(which)) await say(LINES.effectHow(which))
    } catch (error) {
      if (!(error instanceof EffectError)) throw error
      await say({ odd: LINES.effectOdd, still: LINES.effectStill, long: LINES.effectLong }[error.why])
    }
  }

  async function reactAnime(action) {
    // It used to take people out, so an admin may still mean that.
    if (action === 'kick' && !allowed) return say(LINES.kickMoved)
    if (!mode.weeb) return say(action === 'kick' && chat.isGroup && (isOwner || (await chat.group()).isAdmin(sender)) ? LINES.kickMoved : LINES.weebNeeded(isOwner))
    // The bot is never among the targets, but people do like to hit it.
    const target = targets[0] ?? (request.tagsMe || request.quotedKey?.fromMe ? chat.me?.[0] : undefined)
    const actor = sender[0], solo = SOLO_REACTIONS[action]
    if (!target && !solo) return say(LINES.animeWho(action))
    if (target && sender.includes(target) && !solo) return say(LINES.animeSelf(action))
    await send({ sticker: labelSticker(await fetchReaction(action)) })
    // A sticker can't have words on it, so who did what to whom comes right after.
    const other = !target || sender.includes(target) ? null : target, verb = REACTIONS[action]
    const did = !other ? solo : verb.includes('{target}') ? verb.replace('{target}', tag(other)) : `${verb} ${tag(other)}`
    await send({ text: `${actor ? tag(actor) : 'someone'} ${did}`, mentions: [actor, other].filter(Boolean) }, { quote: false })
  }

  /** These are about the bot itself, so they stay in the owner's private chat. */
  async function forOwner(act) {
    if (!isOwner) return say(LINES.ownerOnly)
    return chat.isGroup ? say(LINES.dmOnly) : act()
  }

  async function findAndSend() {
    if (!args) return say(LINES.soundHow)
    const found = best(await search(args, 'meme'), 'meme', args)
    if (!found) return say(LINES.notFound)
    await sendAudio(await fetchSound(found), 60)
  }

  /** One leaderboard for whatever was asked: stones, coins, messages, all wins, or the wins of one game. Everyone in every group is on it. */
  commands.lb = async () => {
    const word = args.toLowerCase().replace(/@\S+/g, '').replace(/[^a-z ]/g, '').trim().replace(/\s+/g, ' ')
    if (!word) return say(LINES.lbHow)
    const board = LEADERBOARDS[word]
    if (!board) return say(LINES.lbUnknown(word.slice(0, 30)))
    const game = board.startsWith('game:') ? board.slice(5) : '', named = ids => stones?.nameOf?.(ids) || people?.nameOf?.(ids) || 'someone'
    const [title, unit, rows] = game ? [`${GAME_TITLES[game]} winners`, 'win', stones?.gameRanking?.(null, game, GLOBAL_TOP) ?? []]
      : board === 'rich' ? ['richest', 'coin', coins.ranking(GLOBAL_TOP).map(({ ids, coins: count }) => ({ ids, name: named(ids), count }))]
      : board === 'xpTop' ? ['highest ranks', 'xp', (stones?.everyone ? xpBoard({ stones, poke }) : []).slice(0, GLOBAL_TOP).map(({ ids, name: who, total }) => ({ ids, name: who, count: total, badge: rankOf(total).emoji }))]
      : board === 'stonesTop' ? ['most stones', 'stone', (stones?.ranking?.(null) ?? []).slice(0, GLOBAL_TOP)]
      : board === 'bets' ? ['best at betting', '', (stones?.betRanking?.(GLOBAL_TOP) ?? []).map(({ ids, name: who, won, made }) => ({ ids, name: who, count: `${Math.round(won / made * 100)}%`, about: `${won} of ${made}` }))]
      : board === 'givers' ? ['biggest givers', 'coin', stones?.countRanking?.(GIVEN, GLOBAL_TOP) ?? []]
      : board === 'thieves' ? ['biggest thieves', 'coin', stones?.countRanking?.(STOLEN, GLOBAL_TOP) ?? []]
      : board === 'losers' ? ['biggest losers', 'coin', stones?.countRanking?.(LOST, GLOBAL_TOP) ?? []]
      : board === 'wins' ? ['all game winners', 'win', (stones?.winsRanking?.(null, GLOBAL_TOP) ?? []).map(entry => ({ ...entry, count: entry.total }))]
      : ['biggest yappers', 'message', stones?.countRanking?.('messages', GLOBAL_TOP) ?? []]
    if (!rows.length) return say(game ? LINES.lbNobody(GAME_TITLES[game]) : board === 'bets' ? LINES.lbFewBets(LEAST_BETS) : LINES.lbEmpty)
    const lines = rows.map(({ name: who, count, badge, about }, at) => `${['🥇', '🥈', '🥉'][at] ?? `${at + 1}.`} ${badge ? `${badge} ` : ''}${who || 'someone'} *${count.toLocaleString('en-US')}*${about ? ` (${about})` : ''}`)
    // Someone's photo only goes on the picture in a chat they're in.
    const members = chat.isGroup ? (await chat.group()).people ?? [] : [sender], isHere = members.some(ids => ids.some(id => rows[0].ids.includes(id)))
    await send(await pictured({ text: [LINES.lbTitle(title), ...lines, ...(board === 'bets' ? [LINES.lbBetsNote(LEAST_BETS)] : []), LINES.lbEveryone].join('\n') }, chat.draw, {
      title, ids: isHere ? rows[0].ids : [], rows: rows.map(({ name: who, count, about }) => ({ name: who || 'someone', value: count, note: about ?? (count === 1 || unit === 'xp' ? unit : `${unit}s`) }))
    }))
  }

  return commands[name]()
}
