import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import makeWASocket, { DisconnectReason, generateMessageIDV2, makeCacheableSignalKeyStore, normalizeMessageContent, proto, useSqliteAuthState } from 'baileys'
import pino from 'pino'
import qrcode from 'qrcode-terminal'
import { createActivity, dayOf } from './activity.js'
import { runAdmin } from './admin.js'
import { createAfk } from './afk.js'
import { createAway } from './away.js'
import { createBackup, isWeeklyTime } from './backup.js'
import { createMatchBets, resultMessage } from './matchbets.js'
import { createBomb } from './bomb.js'
import { dueIn, isWishingTime, wish } from './birthday.js'
import { renderBirthday, renderBoard, renderPair, renderSheet, renderWanted, renderWeek } from './board.js'
import { createBot } from './bot.js'
import { config, DATA_DIR } from './config.js'
import { graphemes } from './emoji.js'
import { createFlags } from './flags.js'
import { tag } from './fun.js'
import { createFuse } from './fuse.js'
import { createGemini } from './gemini.js'
import { createHangman } from './hangman.js'
import { createImposter } from './imposter.js'
import { createHealth, freeSpace, inGigabytes, inTime, LOW_SPACE } from './health.js'
import { cleanUp, isCleaningTime } from './cleanup.js'
import { createDice } from './dice.js'
import { createJobs } from './job.js'
import { createDuels } from './duel.js'
import { createLottery, TICKET } from './lottery.js'
import { createLimit } from './limit.js'
import { createLore } from './lore.js'
import { createMemory } from './memory.js'
import { awardsOf, greeting, momentAt } from './newyear.js'
import { createPace, isTooMuch } from './pace.js'
import { createPhotos } from './photos.js'
import { createPower } from './power.js'
import { personOf, playFlag, playGuess, playMath, playPokeGuess, playScramble, runningGame, stopGame } from './play.js'
import { createPokeGuess, createPokeZoom } from './pokeguess.js'
import { createPoke } from './poke.js'
import { createPokedata } from './pokedata.js'
import { createSeen } from './seen.js'
import { createState } from './state.js'
import { createClosest } from './closest.js'
import { createMath } from './math.js'
import { createScramble } from './scramble.js'
import { createCoins } from './coins.js'
import { answerLine } from './marry.js'
import { createPeople } from './people.js'
import { createLoad } from './load.js'
import { createPortal, createPost } from './portal.js'
import { createReminders } from './remind.js'
import { FOR_ADMINS, laneOf, readCommand } from './commands.js'
import { damaged, openStore } from './store.js'
import { evaluate, isExtraCopy, readMessage, userIds, withoutTag } from './trigger.js'
import { createStones } from './stones.js'
import { countOldLosses, countOldMoves } from './money.js'
import { giveDayBack, growSavings } from './tenfold.js'
import { createTrouble, isBadMedia, isOffline, reasonOf } from './trouble.js'
import { createUpdate, RESTART } from './update.js'
import { createVibe } from './vibe.js'
import { LINES } from './voice.js'
import { createUsage } from './usage.js'
import { createTtt } from './ttt.js'
import { createHorse } from './horse.js'
import { createPenalty } from './penalty.js'
import { createRoulette } from './roulette.js'
import { createCrash } from './crash.js'
import { betMost } from './xp.js'
import { createTaboo } from './taboo.js'
import { renderTomatoes } from './tomato.js'
import { createBounties } from './bounty.js'
import { createLoans } from './loan.js'
import { createDrawPage, createSketch } from './sketch.js'
import { createSurvive } from './survive.js'
import { batteryLevel, createLive, snapshotOf } from './live.js'
import { createWaits } from './waits.js'
import { createWelcome, joinedIn } from './welcome.js'
import { createWyr } from './wyr.js'

const MAX_AGE_SECONDS = 120
const ACTIVE_MS = 5 * 60_000
const MAX_NOTICES = 5
/** Being away for less than this isn't worth a message to the owner. */
const SHORT_BREAK = 5 * 60_000
/** WhatsApp counts every look at a group's members, and games look often. */
const GROUP_INFO_MS = 60_000
// The login service restarts the bot after a crash, but not after exit code 0. Problems that need a person
// end with 0, so it never asks WhatsApp for pairing codes over and over.
const NEEDS_YOU = 0

if (!config.apiKey) {
  console.error('GEMINI_API_KEY is missing. Copy .env.example to .env and fill it in.')
  process.exit(NEEDS_YOU)
}

const crashFile = path.join(DATA_DIR, 'crash.json'), stoppedFile = path.join(DATA_DIR, 'stopped')
/** Leaves a note about why it's going down. Written right before the end, so the owner can read it once the launcher has started the bot again. */
const leaveNote = message => { try { writeFileSync(crashFile, JSON.stringify({ at: Date.now(), message }), { mode: 0o600 }) } catch { /* A full phone can't take notes either. */ } }
process.on('uncaughtExceptionMonitor', error => leaveNote(reasonOf(error)))

// Before anything reads a wallet.
growSavings(DATA_DIR)

const logger = pino({ level: 'error' })
const pace = createPace()
const load = createLoad({ fullness: pace.fullness }).start()
const trouble = createTrouble({
  store: openStore(path.join(DATA_DIR, 'trouble.json')),
  say: async text => Boolean(online && owner.length && await tell(owner[0], { text }))
})
const state = createState()
const memory = createMemory()
const gemini = createGemini(undefined, undefined, undefined, memory, memory.notes)
const activity = createActivity()
const checkAfk = createAfk({ state })
const coins = createCoins()
const usage = createUsage()
const waits = createWaits()
const hangman = createHangman({ store: openStore(path.join(DATA_DIR, 'hangman.json')) })
const backup = createBackup()
const update = createUpdate()
const photos = createPhotos()
const seenTexts = createSeen()
setInterval(() => seenTexts.sweep(), 10 * 60_000).unref()
const flags = createFlags()
const math = createMath()
const scramble = createScramble({ store: openStore(path.join(DATA_DIR, 'scramble.json')) })
const pokeGuess = createPokeGuess(), pokeZoom = createPokeZoom()
const people = createPeople()
const closest = createClosest({ store: openStore(path.join(DATA_DIR, 'closest.json')) })
const pay = (jid, ids, amount) => coins.earn(jid, ids, amount, dayOf(Date.now())).paid
const lore = createLore({ store: openStore(path.join(DATA_DIR, 'lore.json')) })
// Games against the clock have their own queue, so a slow answer to something else can't make anyone run out of time.
const sayInGame = (jid, text) => inOrder(`bomb ${jid}`, () => tell(jid, { text }))
const wyr = createWyr({ say: sayInGame, pay })
giveDayBack({ coins, dir: DATA_DIR })
const dice = createDice({ coins, mark: (...about) => mark(...about), announce: sayInGame })
const jobs = createJobs({ coins, announce: sayInGame })
const lottery = createLottery({ store: openStore(path.join(DATA_DIR, 'lottery.json')), coins }), duels = createDuels()
const reminders = createReminders({ store: openStore(path.join(DATA_DIR, 'reminders.json')) })
const matchBets = createMatchBets({ store: openStore(path.join(DATA_DIR, 'matchbets.json')), coins, lottery, mark: (...about) => mark(...about) })
/** Like sayInGame, for anything that can be sent. Returns the sent message, or null when that didn't work. */
const sendInGame = (jid, content) => new Promise(resolve => inOrder(`bomb ${jid}`, async () => resolve(await tell(jid, content))))
const loans = createLoans({ coins })
const bounties = createBounties({ store: openStore(path.join(DATA_DIR, 'bounties.json')), coins, say: sendInGame }), { beat } = bounties
const bomb = createBomb({
  beat,
  draw: data => draw(data),
  say: sendInGame,
  pay,
  mark: (...about) => mark(...about),
  check: (category, answer) => gemini.isOne(category, answer)
})
const imposter = createImposter({
  beat,
  say: sendInGame, pay, dm: (ids, text) => dm(ids, text), knows: ids => ids.some(id => privateChats.has(id)),
  // Opens the chat with the bot with a word already typed.
  link: () => `https://wa.me/${sock.user.id.split(/[:@]/)[0]}?text=word`,
  mark: (...about) => mark(...about)
})
const ttt = createTtt({ say: sendInGame, pay, beat, mark: (...about) => mark(...about) })
const penalty = createPenalty({ say: sendInGame, pay, beat, mark: (...about) => mark(...about), link: () => `https://wa.me/${sock.user.id.split(/[:@]/)[0]}` })
/** The biggest bet someone's rank allows, for joining a game with a reaction. */
const mostBet = ids => betMost({ stones, poke }, ids)
const horse = createHorse({ store: openStore(path.join(DATA_DIR, 'horse.json')), say: sendInGame, coins, most: mostBet, beat, mark: (...about) => mark(...about) })
const roulette = createRoulette({ store: openStore(path.join(DATA_DIR, 'roulette.json')), say: sendInGame, coins, most: mostBet, lottery, beat, mark: (...about) => mark(...about) })
const crashes = createCrash({ store: openStore(path.join(DATA_DIR, 'crash.json')), say: sendInGame, coins, most: mostBet, lottery, beat, mark: (...about) => mark(...about) })
const taboo = createTaboo({ store: openStore(path.join(DATA_DIR, 'taboo.json')), coins, lottery })
const sketch = createSketch({
  store: openStore(path.join(DATA_DIR, 'draw.json')), page: createDrawPage({ ...config.live, post: createPost() }), draw: data => draw(data),
  say: sendInGame, pay, beat, dm: (ids, text) => dm(ids, text), knows: ids => ids.some(id => privateChats.has(id)),
  link: () => `https://wa.me/${sock.user.id.split(/[:@]/)[0]}?text=draw`,
  mark: (...about) => mark(...about)
})
const survive = createSurvive({
  store: openStore(path.join(DATA_DIR, 'survive.json')), draw: data => draw(data), say: sendInGame, pay, beat, dm: (ids, text) => dm(ids, text),
  judge: ({ chat, ...about }) => gemini.judgePlans({ ...about, language: state.languageOf(chat) }),
  link: () => `https://wa.me/${sock.user.id.split(/[:@]/)[0]}?text=${encodeURIComponent('my plan: ')}`,
  mark: (...about) => mark(...about)
})
const fuse = createFuse({
  say: async (jid, text) => (await tell(jid, { text }))?.key.id,
  react: (jid, key, text) => tell(jid, { react: { text, key } }),
  ask: request => gemini.nameOne(request)
})
/** Counts towards someone's stones. */
const mark = (...about) => stones.mark(...about)
const poke = createPoke({
  data: createPokedata(), store: openStore(path.join(DATA_DIR, 'poke.json')), coins, today: () => dayOf(Date.now()), mark, beat,
  announce: (jid, text) => inOrder(jid, () => tell(jid, { text })),
  /** For a journey started in private: the first registered group this person is in. */
  async findGroup(ids) {
    for (const { jid } of state.groups()) {
      const { people } = await groupInfo(jid).catch(() => ({ people: [] }))
      if (people.some(each => each.some(id => ids.includes(id)))) return jid
    }
    return null
  }
})
/** New stones that still have to be announced, by group and person. One action can earn several, and they go into one message. */
const found = new Map()
const stones = createStones({
  store: openStore(path.join(DATA_DIR, 'stones.json')), today: () => dayOf(Date.now()),
  lookUp(ids) {
    return {
      married: people.isMarried(ids) ? 1 : 0,
      coins: coins.balance(null, ids), streak: [0, 1].some(ago => dayOf(Date.now() - ago * 24 * 60 * 60_000) === coins.get(null, ids, 'daily')) ? coins.get(null, ids, 'streak') ?? 0 : 0, ...poke.progress(ids)
    }
  },
  earned(chat, name, fresh, ids) {
    const key = `${chat} ${ids[0]}`, waiting = found.get(key)
    if (waiting) return waiting.push(...fresh)
    found.set(key, [...fresh])
    // After whatever earned them has been answered.
    inOrder(chat, async () => { const all = found.get(key); found.delete(key); await tell(chat, { text: LINES.stoneNew(name || tag(ids[0]), all), ...(!name && { mentions: [ids[0]] }) }) })
  }
})
// Gives and robs the coin logs still hold, counted once, so the old ones are on /lb givers and /lb thieves too.
countOldMoves({ coins, stones, marker: path.join(DATA_DIR, 'money-counted') })
countOldLosses({ coins, stones, marker: path.join(DATA_DIR, 'losses-counted'), waiting: ids => matchBets.of(ids).reduce((sum, { stake }) => sum + stake, 0) })
{
  const { ran } = stones.totals()
  usage.remember({ ...ran, daily: coins.totals().dailies })
}
const handle = createBot({ gemini, state, activity, coins, hangman, flags, wyr, lore, bomb, fuse, pokeGuess, pokeZoom, people, closest, math, scramble, photos, poke, stones, dice, jobs, lottery, duels, matchBets, imposter, ttt, penalty, horse, roulette, crash: crashes, taboo, bounties, sketch, survive, usage, reminders, waits, trouble, limit: createLimit(), adminLimit: createLimit({ max: 12 }),
  // Where someone's own page is. Only with a live page to send it to.
  pageLink: config.live.url && config.live.token ? code => new URL(`/p/${code}`, config.live.url).href : null
})
if (damaged.length) trouble.note('damaged file', LINES.damaged(damaged))

/** A map that forgets its oldest entries. */
class Recent extends Map {
  set(key, value) {
    if (this.size >= 1000) this.delete(this.keys().next().value)
    return super.set(key, value)
  }
}
const sent = new Recent()
const seen = new Recent()
const groups = new Map()
/** When each of them was looked up, and when something last changed in it. */
const lookedAt = new Map(), changedAt = new Map()
/** Ids of what the bot sent in each chat since it started, oldest first. */
const sentIn = new Map()
const queues = new Map()
const away = createAway()
/** When the bot last answered in each chat. */
const talkedAt = new Map()
const missed = new Map()
let online = false
/** Since when it has been connected without a break. */
let connectedAt = 0
/** What people call themselves on WhatsApp, by id, as far as the bot has seen since it started. */
const names = new Recent()
let owner = config.ownerNumber ? [`${config.ownerNumber}@s.whatsapp.net`] : []

const { state: auth, saveCreds } = await useSqliteAuthState({ dbPath: path.join(DATA_DIR, 'session.db') })
const sock = makeWASocket({
  logger,
  auth: { creds: auth.creds, keys: makeCacheableSignalKeyStore(auth.keys, logger) },
  autoConnect: false,
  // Keep notifications working on the phone, and leave old chats alone.
  markOnlineOnConnect: false,
  syncFullHistory: false,
  shouldSyncHistoryMessage: () => false,
  getMessage: async key => sent.get(key.id),
  cachedGroupMetadata: async jid => groups.get(jid)
})

sock.ev.on('creds.update', saveCreds)
for (const event of ['groups.update', 'group-participants.update']) {
  sock.ev.on(event, update => {
    for (const item of [update].flat()) {
      groups.delete(item.id)
      changedAt.set(item.id, Date.now())
    }
  })
}

const welcome = createWelcome({ state, tell, isMe: id => userIds(sock.user?.id, sock.user?.lid).includes(id) })

/** Until when WhatsApp doesn't let this number start new private chats, and until when the bot leaves it alone after a warning. */
let lockedUntil = 0, heldUntil = 0
const limitedUntil = () => Math.max(lockedUntil, heldUntil)
function setLimited({ isActive, timeEnforcementEnds }) {
  // "Not locked" doesn't undo a warning, and /health asks for this too.
  lockedUntil = isActive ? timeEnforcementEnds?.getTime() || Date.now() + 60 * 60_000 : 0
  if (lockedUntil > Date.now()) trouble.note('limited', LINES.limited(clock(lockedUntil)))
}
sock.ev.on('message-capping.update', ({ capping_status: status }) => {
  if (!/WARNING|CAPPED/.test(status)) return
  heldUntil = Math.max(heldUntil, Date.now() + 24 * 60 * 60_000)
  trouble.note('limited', LINES.limitWarning)
})

/** Messages WhatsApp refused, with its reason. It only says so a moment after they were sent. */
const refused = new Recent()
sock.ev.on('messages.update', updates => {
  for (const { key, update } of updates) if (key.fromMe && update.status === proto.WebMessageInfo.Status.ERROR) refused.set(key.id, update.messageStubParameters?.[0] ?? '')
  // Votes in the bot's own polls, which only /imposter counts. Whoever voted had to join, so they may play.
  for (const { key, update } of updates) for (const { vote, pollUpdateMessageKey: from } of update.pollUpdates ?? []) {
    if (!isGroup(key.remoteJid ?? '') || !from) continue
    const voter = { ...from }
    complete(voter)
    imposter.voted(key.remoteJid, key.id, userIds(voter.participant, voter.participantAlt), (vote?.selectedOptions ?? []).map(option => Buffer.from(option).toString('hex')))
  }
})

/** A time today, or a day and a time. */
const clock = at => new Date(at).toLocaleString('en-GB', { ...(dayOf(at) !== dayOf(Date.now()) && { day: 'numeric', month: 'short' }), hour: '2-digit', minute: '2-digit' })

/** Tells the owner when the bot went down without being asked to. Once, after the first connection. */
function reportBreak() {
  const wasStopped = existsSync(stoppedFile), last = away.lastOnline
  let crash = null
  try { crash = JSON.parse(readFileSync(crashFile, 'utf8')) } catch { /* It didn't crash, or couldn't say why. */ }
  rmSync(stoppedFile, { force: true })
  rmSync(crashFile, { force: true })
  if (crash) trouble.note('crash', LINES.crashed(clock(crash.at), crash.message))
  else if (!wasStopped && last && Date.now() - last > SHORT_BREAK) trouble.note('break', LINES.wasOff(clock(last), clock(Date.now())))
}

let pairing = false, isFirst = true
sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr, reachoutTimeLock }) => {
  if (reachoutTimeLock) setLimited(reachoutTimeLock)
  if (qr && !config.botNumber) qrcode.generate(qr, { small: true })
  if (qr && config.botNumber && !pairing) {
    pairing = true
    try {
      const code = await sock.requestPairingCode(config.botNumber)
      console.log(`Pairing code: ${code}\nOn the phone: WhatsApp > Settings > Linked Devices > Link a Device > Link with phone number instead`)
    } catch (error) {
      pairing = false
      console.error('Could not get a pairing code:', error.message)
    }
  }
  if (connection === 'open') {
    online = true
    connectedAt = Date.now()
    if (isFirst) reportBreak()
    isFirst = false
    away.cameBack()
    const updated = update.outcome()
    // Groups only see that it was updating and is back.
    for (const key of away.takeNotices()) tell(key.remoteJid, { text: LINES.back, edit: key })
    trouble.flush()
    // Whoever asked for it with /vibecode hears it where they asked. In private that's the owner's own chat already.
    const waited = updated ? vibe.landed(updated) : []
    if (updated && owner.length && !waited.some(chat => !isGroup(chat))) tell(owner[0], { text: updated.worked ? LINES.updateWorked(updated.title, updated.notes) : LINES.updateFailed(updated.title) })
    console.log(`Connected. Tag the bot in a group, or send it a private message.`)
    if (owner.length) {
      owner = await allIds(owner[0])
      console.log(`Owner number set${owner.length > 1 ? '' : ', but its hidden WhatsApp id is unknown so far'}.`)
    }
  }
  if (connection === 'close') {
    if (online) away.wentOffline()
    online = false
    const status = lastDisconnect?.error?.output?.statusCode
    const fatal = {
      [DisconnectReason.loggedOut]: 'WhatsApp logged the bot out. Delete data/session.db and link it again.',
      [DisconnectReason.forbidden]: 'WhatsApp refused this account. It may be restricted.',
      [DisconnectReason.multideviceMismatch]: 'WhatsApp refused this device. Delete data/session.db and link it again.',
      [DisconnectReason.connectionReplaced]: 'Another copy of the bot is using this session. Stop it first.'
    }[status]
    if (fatal) {
      console.error(fatal)
      leaveNote(fatal)
      process.exit(NEEDS_YOU)
    }
  }
})

/** A person's phone number id and hidden id (LID), as far as WhatsApp tells us. */
async function allIds(jid) {
  const { lidMapping } = sock.signalRepository
  const other = await (jid.endsWith('@lid') ? lidMapping.getPNForLID(jid) : lidMapping.getLIDForPN(jid)).catch(() => null)
  return userIds(jid, other)
}

async function findNumber(number) {
  const [match] = await sock.onWhatsApp(number) ?? []
  return match?.exists ? match.jid : null
}

/** Everyone's other id, as far as it came by. */
const otherIds = new Recent()
const pair = (...ids) => { const [one, other] = userIds(...ids); if (other) { otherIds.set(one, other); otherIds.set(other, one) } }
/** WhatsApp sometimes leaves out one of a person's two ids. Nobody should turn into a stranger over that. */
function complete(key) {
  const [who, alt] = isGroup(key.remoteJid ?? '') ? ['participant', 'participantAlt'] : ['remoteJid', 'remoteJidAlt']
  if (!key[who]) return
  if (key[alt]) pair(key[who], key[alt])
  else key[alt] = otherIds.get(userIds(key[who])[0])
}

/** What a group looks like, from memory when that's recent enough. Everyone who joins, leaves or becomes an admin makes it forget. */
async function groupMetadata(jid, maxAge = Infinity) {
  const at = Date.now()
  if (groups.has(jid) && at - lookedAt.get(jid) < maxAge) return groups.get(jid)
  const found = await sock.groupMetadata(jid)
  for (const { id, lid, phoneNumber } of found.participants) pair(id, lid, phoneNumber)
  // Someone may have joined while it was looking.
  if (!(changedAt.get(jid) >= at)) {
    groups.set(jid, found)
    lookedAt.set(jid, at)
  }
  return found
}

/** Every member as a list of their ids, without the bot itself and its owner. */
function membersOf({ participants }) {
  const own = [...userIds(sock.user.id, sock.user.lid), ...owner]
  return participants.map(({ id, lid, phoneNumber }) => userIds(id, lid, phoneNumber)).filter(ids => ids.length && !ids.some(id => own.includes(id)))
}

const isGroup = jid => jid.endsWith('@g.us')

/** Who is in a group and who runs it. With `isFresh` it asks WhatsApp again, which is only needed before doing something to people. */
async function groupInfo(chat, { isFresh = false } = {}) {
  const { participants } = await groupMetadata(chat, isFresh ? 0 : GROUP_INFO_MS)
  const ids = person => userIds(person.id, person.lid, person.phoneNumber)
  const isAdmin = wanted => participants.some(person => person.admin && ids(person).some(id => wanted.includes(id)))
  const mine = userIds(sock.user.id, sock.user.lid)
  const find = id => participants.find(person => ids(person).includes(id))?.id
  const isBoss = id => participants.some(person => ids(person).includes(id) && ids(person).some(own => owner.includes(own)))
  const others = participants.filter(person => !ids(person).some(id => mine.includes(id)))
  return { isAdmin, isBoss, find, members: others.map(({ id }) => id), people: others.map(ids), botIsAdmin: isAdmin(mine) }
}

/** Someone's profile picture, or null when there is none or it can't be seen. */
async function photoOf(id, { isBig = false } = {}) {
  try {
    const url = await sock.profilePictureUrl(id, isBig ? 'image' : 'preview', 3000)
    if (!url || !new URL(url).hostname.endsWith('.whatsapp.net')) return null
    const response = await fetch(url, { signal: AbortSignal.timeout(3000), redirect: 'error' })
    const data = response.ok ? Buffer.from(await response.arrayBuffer()) : null
    return data && data.length < 1_000_000 ? data : null
  } catch {
    return null
  }
}

/** The picture of a ranking, or of two people for /ship, with the photos looked up. */
async function draw({ kind, ids, names, ...data }) {
  const face = id => id ? photoOf(id, { isBig: true }) : null
  if (kind === 'bday') return renderBirthday({ name: names[0], avatar: await face(ids[0]) })
  if (kind === 'wanted') return renderWanted({ ...data, name: names[0], avatar: await face(ids[0]) })
  if (kind === 'sheet') return renderSheet({ ...data, name: names[0], avatar: await face(ids[0]) })
  if (kind === 'tomato') return renderTomatoes({ ...data, name: names[0], avatar: await face(ids[0]) })
  if (kind === 'week') return renderWeek({ ...data, avatar: await face(ids[0]) })
  if (kind !== 'pair') return renderBoard({ ...data, avatar: await face(ids?.[0]) })
  const avatars = await Promise.all(ids.map(face))
  return renderPair({ ...data, people: avatars.map((avatar, at) => ({ name: names[at], avatar })) })
}

let updating = false
/** Gets the newest version and restarts into it. The launcher goes back if it doesn't start. */
async function updateBot(say) {
  if (updating) { await say(LINES.updateBusy); return 'busy' }
  updating = true
  try {
    const found = await update.check()
    if (!found) { await say(LINES.updateNone); return 'none' }
    await say(LINES.updateFound(found.title))
    await update.install(found)
  } catch (error) {
    console.error('Update failed:', error.message)
    await say(error.needsSetup ? LINES.updateSetup : LINES.updateBroken)
    return 'failed'
  } finally {
    updating = false
  }
  writeFileSync(path.join(DATA_DIR, 'updating'), '')
  // Not awaited: this answer has to finish first, or its own message would wait for the restart.
  setTimeout(() => goodbye(RESTART), 500)
  return 'installed'
}

async function sendBackup(jid = owner[0]) {
  const { name, content } = backup.make()
  await tell(jid, { document: Buffer.from(content), fileName: name, mimetype: 'application/json', caption: LINES.backupCaption })
}

/** Things that happen by the clock: a backup every day, and on Sunday evening a copy of it in the owner's chat. */
let working = false
async function routine() {
  if (!online || working) return
  working = true
  try {
    if (backup.isDue()) backup.make()
    if (!isWeeklyTime(Date.now())) return
    const today = dayOf(Date.now())
    if (owner.length && state.recapOf('owner').last !== today) {
      state.setRecap('owner', { last: today })
      await sendBackup()
    }
  } catch (error) {
    console.error('Routine failed:', error.message)
    trouble.failed(isOffline(error) ? 'internet' : 'backup', error, { needs: isOffline(error) ? Infinity : 1 })
  } finally {
    working = false
  }
}
setInterval(routine, 60_000).unref()

/** Every night at 12 am: leftover temp folders from downloads go, and big logs get cut down. */
let cleanedOn = ''
async function cleanNightly() {
  if (!isCleaningTime(Date.now(), cleanedOn)) return
  cleanedOn = new Date().toDateString()
  const { removed, freed } = await cleanUp({ data: DATA_DIR })
  if (removed) console.log(`Nightly clean: removed ${removed}, freed ${(freed / 1e6).toFixed(1)} mb`)
}
setInterval(() => cleanNightly().catch(error => console.error('Nightly clean failed:', error.message)), 60_000).unref()

/** A full phone can't save anything any more, so the owner hears about it before that. */
async function checkSpace() {
  const free = await freeSpace().catch(() => Infinity)
  if (free < LOW_SPACE) trouble.note('space', LINES.spaceLow(inGigabytes(free)))
}
setInterval(checkSpace, 60 * 60_000).unref()
checkSpace()

const awards = async chat => awardsOf({ chat, people: (await groupInfo(chat)).people, activity, coins, stones, poke })
/** When someone last wrote in each group, since the bot started. */
const wroteAt = new Map()
/** On New Year's Eve: a word an hour and five minutes before, and at midnight the awards. Looks every second, to be on time. */
function celebrate() {
  const moment = online && momentAt(Date.now())
  if (!moment) return
  const { key, year } = moment, what = `${year} ${key}`
  for (const { jid } of state.groups()) {
    // Not where the owner turned it off with /group.
    if (state.hadNewYear(jid, what) || state.recapOf(jid).off) continue
    state.setNewYear(jid, what)
    // The countdown is for people who are there. Midnight is for everyone.
    if (key !== 'midnight' && Date.now() - (wroteAt.get(jid) ?? 0) > 2 * 60 * 60_000) continue
    inOrder(jid, async () => {
      if (key !== 'midnight') return tell(jid, { text: LINES.countdown[key](year) })
      await tell(jid, greeting({ year, awards: await awards(jid).catch(() => []) }))
    })
  }
}
setInterval(celebrate, 1000).unref()

/** Wishes people a happy birthday, once a year in every group they're in. */
async function wishBirthdays() {
  if (!online || !isWishingTime(Date.now())) return
  for (const { jid } of state.groups()) {
    if (!state.isGroupOn(jid) || pace.breakFor(jid)) continue
    const info = await groupInfo(jid).catch(() => null)
    if (!info) continue
    for (const ids of dueIn({ chat: jid, members: info.people, people, now: Date.now() })) {
      // Remembered first. A wish that failed is better than one that repeats every minute.
      people.setWished(jid, ids, new Date().getFullYear())
      inOrder(jid, async () => tell(jid, await wish({ ids, name: activity.nameOf(jid, ids) || people.nameOf(ids), draw })))
    }
  }
}
setInterval(() => wishBirthdays().catch(error => console.error('Could not wish a birthday:', error.message)), 60_000).unref()

/** Draws each group's lottery on Sunday night. A group the bot is off in keeps its pot for later. */
function drawLotteries() {
  if (!online) return
  for (const jid of lottery.due(Date.now())) {
    if (!state.isGroupOn(jid) || pace.breakFor(jid)) continue
    // Drawn first, then told. A message that fails is better than paying twice.
    const result = lottery.draw(jid, Date.now())
    if (!result) continue
    const people = result.winners ?? [result.refunded], mentions = people.map(({ ids }) => ids[0])
    const text = result.winners
      ? LINES.lotteryWon({ winners: result.winners.map(winner => ({ ...winner, who: tag(winner.ids[0]) })), pot: result.pot, tickets: result.tickets })
      : LINES.lotteryAlone({ who: tag(mentions[0]), refund: result.refunded.count * TICKET, pot: result.pot })
    inOrder(jid, () => tell(jid, { text, mentions }))
  }
}
setInterval(() => { try { drawLotteries() } catch (error) { console.error('Could not draw a lottery:', error.message) } }, 60_000).unref()

/** Pays out the football bets whose matches are over, and tells their groups. The coins move even where the bot is off or on a break. */
async function settleMatches() {
  if (!online) return
  for (const report of await matchBets.settle()) {
    if (!state.isGroupOn(report.chat) || pace.breakFor(report.chat)) continue
    inOrder(report.chat, () => tell(report.chat, resultMessage(report)))
  }
}
setInterval(() => settleMatches().catch(error => console.error('Could not settle the match bets:', error.message)), 5 * 60_000).unref()

/** The ones on their way, so a slow send doesn't go out twice. */
const reminding = new Set()
/** Sends every reminder whose time has come, as a reply to the message it was about. */
function remind() {
  if (!online) return
  for (const { chat, name, total } of bounties.expired()) inOrder(`bomb ${chat}`, () => tell(chat, { text: LINES.bountyOver(name, total) }))
  for (const { chat, ids, ...found } of loans.visit()) inOrder(`bomb ${chat}`, () => tell(chat, { text: LINES.loanVisit({ who: tag(ids[0]), ...found }), mentions: [ids[0]] }))
  for (const { chat, word } of taboo.over()) inOrder(`bomb ${chat}`, () => tell(chat, { text: LINES.tabooSafe(word) }))
  for (const entry of reminders.due()) {
    const { chat, quoted } = entry
    if (reminding.has(entry) || (isGroup(chat) && !state.isGroupOn(chat)) || pace.breakFor(chat)) continue
    reminding.add(entry)
    // Not in line with the answers, where a slow one would hold it up.
    inOrder(`remind ${chat}`, async () => {
      try {
        const seenText = quoted && isGroup(chat) ? seenTexts.find(chat, quoted.id) : null
        // Gone for everyone means it isn't shown again.
        const onto = quoted && !seenText?.deleted ? { quoted: { key: { remoteJid: chat, ...quoted }, message: { conversation: seenText?.text ?? LINES.remindQuoted } } } : {}
        // Removed only once it's out: twice is better than never.
        if (await tell(chat, reminders.message(entry), onto)) reminders.remove(entry)
        else reminders.failed(entry)
      } finally { reminding.delete(entry) }
    })
  }
}
setInterval(remind, 5000).unref()

async function respond(message, request) {
  const chat = message.key.remoteJid
  // What was still waiting when the group got unregistered.
  if (isGroup(chat) && !request.admin && !state.isGroupOn(chat)) return
  const began = Date.now()
  const language = state.languageOf(chat)
  const spent = { download: 0, send: 0 }
  const timed = async (step, promise) => {
    const start = Date.now()
    try { return await promise } finally { spent[step] += Date.now() - start }
  }

  const send = async (content, { quote = true } = {}) => {
    // Answers to the owner's commands in a group that isn't registered go to the owner's private chat instead.
    const silenced = isGroup(chat) && !state.isGroupOn(chat)
    if (silenced && !(request.admin && owner.length)) return
    const jid = silenced ? owner[0] : chat

    return timed('send', post(jid, content, !silenced && quote ? { quoted: message } : {}))
  }
  // What commands like /delete and /tagall need to know about, and do in, this chat.
  const chatTools = {
    isGroup: isGroup(chat),
    lastSent: count => (sentIn.get(chat) ?? []).slice(-count).reverse().map(id => ({ remoteJid: chat, id, fromMe: true })),
    async remove(key) {
      await post(chat, { delete: key })
      seenTexts.remove(chat, key.id)
      lore.forget(chat, key.id)
      if (sentIn.has(chat)) sentIn.set(chat, sentIn.get(chat).filter(id => id !== key.id))
    },
    /** Adds, removes, promotes or demotes one person. Returns WhatsApp's status, where 200 means done. */
    async changeMember(id, action) {
      if (!state.isGroupOn(chat)) return ''
      const [result] = await sock.groupParticipantsUpdate(chat, [id], action)
      return String(result?.status ?? '')
    },
    findNumber,
    /** What someone really wrote and when, if the bot was there. */
    seen: id => seenTexts.find(chat, id),
    lastDeleted: () => seenTexts.lastDeleted(chat),
    messages: () => seenTexts.list(chat),
    dm,
    /** Sends something as a reply to an earlier message instead of the command. */
    sendOnto: ({ id, fromMe, participant }, text, content) => tell(chat, content, { quoted: { key: { remoteJid: chat, id, fromMe, participant }, message: { conversation: text } } }),
    botName: cleanName(sock.user.name) || 'me',
    me: userIds(sock.user.id, sock.user.lid),
    /** Someone's profile picture, or null when they have none, hide it, or WhatsApp is slow about it. */
    photoOf,
    draw,
    async setMuted(on) {
      if (state.isGroupOn(chat)) await sock.groupSettingUpdate(chat, on ? 'announcement' : 'not_announcement')
    },
    sendBackup: () => sendBackup(chat),
    update: updateBot,
    isBoss: !message.key.fromMe && (request.sender ?? []).some(id => owner.includes(id)),
    vibecode: prompt => vibe.send(chat, prompt),
    health: checkHealth,
    /** Sends something of a game in one line with the answers to it. Returns the sent message, or null when that didn't work. */
    inGame: content => new Promise(resolve => inOrder(`bomb ${chat}`, async () => resolve(await tell(chat, content)))),
    show: view => showScreen(chat, view, message),
    group: options => groupInfo(chat, options),
    /** For the owner, who looks after the groups from the private chat. */
    lookAt: async jid => { const [info, { subject }] = [await groupInfo(jid), await groupMetadata(jid)]; return { ...info, name: subject, game: runningGame({ hangman, flags, pokeGuess, pokeZoom, closest, math, scramble, wyr, bomb, imposter, ttt, penalty, horse, roulette, crash: crashes, sketch, survive }, jid) } },
    leaveBehind,
    modLink: () => portal.link(),
    /** It copies the language of its own last messages, so after a switch those have to go. */
    forgetTalk: jid => gemini.forget(jid, { keepNotes: true })
  }
  const typing = async status => {
    // No typing indicator while it is still deciding whether to answer at all.
    if (!request.admin && request.addressed && request.allowed && (!isGroup(chat) || state.isGroupOn(chat))) await sock.sendPresenceUpdate(status, chat).catch(() => {})
  }
  const download = attachment => timed('download', sock.downloadMediaMessage(
    { key: message.key, message: attachment.message }, 'buffer', {}, { logger, reuploadRequest: sock.updateMediaMessage }
  ))

  // Not awaited: the answer shouldn't wait for the typing indicator.
  typing('composing')
  try {
    // Only the owner's commands need the list. For everything else, having it already makes sending faster.
    const metadata = isGroup(chat) ? await groupMetadata(chat).catch(error => { if (request.admin) throw error; return null }) : null
    if (request.admin) await runAdmin({ request, chatId: chat, group: metadata && { jid: chat, name: metadata.subject, members: membersOf(metadata) }, state, send, resolve: allIds, findNumber })
    else await handle({ chatId: chat, request, send, download, chat: chatTools, language, weeb: state.isWeeb(chat) })
    // It copies the language of its own last messages, so after a switch those have to go.
    if (state.languageOf(chat) !== language) gemini.forget(chat, { keepNotes: true })
    if (isGroup(chat) && state.isGroupOn(chat) && request.sender) stones.check(chat, request.sender, request.name)
  } catch (error) {
    console.error('Request failed:', error.message)
    trouble.failed(isOffline(error) ? 'internet' : request.admin ? `/${request.admin}` : 'answering', error, { where: placeOf(chat), needs: isOffline(error) || isBadMedia(error) ? Infinity : 1 })
    const busy = error.status === 429 || error.statusCode === 429
    await send({ text: busy ? LINES.busy : LINES.failed })
  } finally {
    // Also when the answer couldn't be sent.
    if (request.admin && isGroup(chat) && !state.isGroupOn(chat)) {
      leaveBehind(chat)
    }
    talkedAt.set(chat, Date.now())
    typing('paused')
    const seconds = ms => (ms / 1000).toFixed(1)
    const total = Date.now() - began
    // Times only, never what was said. "arrived" is how old the message was when the bot got to it.
    console.log(`Answered in ${seconds(total)}s: thinking ${seconds(total - spent.send - spent.download)}, download ${seconds(spent.download)}, send ${seconds(spent.send)}, arrived ${seconds(Math.max(0, began - Number(message.messageTimestamp) * 1000))}`)
  }
}

/** Drops what was going on in a group that just got unregistered. */
function leaveBehind(chat) {
  activity.drop(chat)
  gemini.forget(chat)
  seenTexts.drop(chat)
  reminders.drop(chat)
  stopGame({ hangman, flags, pokeGuess, pokeZoom, closest, math, scramble, wyr, bomb, imposter, ttt, penalty, horse, roulette, crash: crashes, sketch, survive }, chat)
  taboo.drop(chat)
  bounties.drop(chat)
}

/** Everything the bot sends goes through here, at a pace that doesn't look like spam. With `isUrgent` it doesn't wait. */
async function post(jid, content, options, turn) {
  await pace.turn(jid, turn)
  // Checked right before every send: nothing ever goes to a group that isn't registered.
  if (isGroup(jid) && !state.isGroupOn(jid)) return null
  // The id is recorded before sending, so the bot never reacts to its own message.
  const messageId = generateMessageIDV2(sock.user.id)
  sent.set(messageId, undefined)
  try {
    const result = await sock.sendMessage(jid, content, { ...options, messageId })
    sent.set(messageId, result?.message)
    // What /delete counts as its last messages.
    if (!content.react && !content.edit && !content.delete) {
      sentIn.set(jid, [...(sentIn.get(jid) ?? []), messageId].slice(-50))
      usage.sent(content)
    }
    return result
  } catch (error) {
    if (isTooMuch(error)) {
      pace.pause(60_000)
      trouble.note('too fast', LINES.toldToSlow)
    }
    throw error
  }
}

/** Sends something that isn't an answer. Returns null when that didn't work. */
async function tell(jid, content, options, turn) {
  if (isGroup(jid) && !state.isGroupOn(jid)) return null
  return post(jid, content, options, turn).catch(error => { console.error('Could not send a notice:', error.message); return null })
}

/** People who wrote to the bot in private. For everyone else, a message starts a new chat, and too many of those get a number limited. */
const privateStore = openStore(path.join(DATA_DIR, 'private.json'))
const privateChats = new Recent((privateStore.data.ids ?? []).map(id => [id, true]))
/** Kept over a restart, so nobody has to write again before they can play. Only ids, never what was said. */
function wrotePrivately(ids) {
  if (ids.every(id => privateChats.has(id))) return
  for (const id of ids) privateChats.set(id, true)
  privateStore.data.ids = [...privateChats.keys()]
  try { privateStore.save() } catch (error) { console.error('Could not save:', error.message) }
}
/** Texts one person in private. Returns null when that didn't work, also when WhatsApp only says so a moment later. */
async function dm(ids, text) {
  if (limitedUntil() > Date.now() && !ids.some(id => privateChats.has(id))) return null
  // The phone number is the id WhatsApp has known the longest.
  const message = await tell(ids.find(id => id.endsWith('@s.whatsapp.net')) ?? ids[0], { text })
  if (!message) return null
  await new Promise(resolve => setTimeout(resolve, 1200))
  if (!refused.has(message.key.id)) return message
  console.error(`WhatsApp refused a private message (${refused.get(message.key.id)}).`)
  // Trying again would make it worse, so it asks first how things are. The answer comes as an event.
  heldUntil = Math.max(heldUntil, Date.now() + 10 * 60_000)
  sock.fetchAccountReachoutTimelock().catch(() => {})
  return null
}

const placeOf = chat => state.groups().find(({ jid }) => jid === chat)?.name ?? (isGroup(chat) ? 'a group' : 'a private chat')

const checkHealth = createHealth({
  gemini, pace, trouble, update, backup,
  /** How WhatsApp feels about this number. */
  async account() {
    const [lock, cap] = await Promise.all(['fetchAccountReachoutTimelock', 'fetchNewChatMessageCap'].map(name => inTime(Promise.resolve(sock[name]()), 8000).catch(() => null)))
    return { since: online && connectedAt, limitedUntil: limitedUntil(), isWarned: /WARNING|CAPPED/.test(cap?.capping_status), isKnown: Boolean(lock) }
  }
})

/** When each chat heard that it's too much right now. */
const hushed = new Recent()
const HUSHED_MS = 10 * 60_000
/** Whether there's too much going on to answer anything more in a chat. It's said once, and after that the bot is just quiet. */
function needsBreak(chat, isForBot = true) {
  const rest = pace.breakFor(chat)
  if (!rest) {
    hushed.delete(chat)
    return false
  }
  if (isForBot && !(performance.now() - hushed.get(chat) < HUSHED_MS) && !pace.isPaused()) {
    hushed.set(chat, performance.now())
    tell(chat, { text: LINES.tooFast(Math.ceil(rest / 1000)) }, {}, { isUrgent: true })
  }
  if (pace.isWornOut()) trouble.note('worn out', LINES.wornOut(pace.sentIn(60)))
  return true
}

/** Shows a game screen, as a reply to the player whose turn it was, so several people can play at once. */
const showScreen = (chat, { text, image }, quoted) => tell(chat, image ? { image, caption: text } : { text }, { quoted })

let apologyTimer
/** Everything missed arrives at once after a break, so each chat gets one answer, to its latest message. */
function apologise(jid, message) {
  missed.set(jid, message)
  clearTimeout(apologyTimer)
  apologyTimer = setTimeout(async () => {
    const waiting = [...missed].slice(-MAX_NOTICES)
    missed.clear()
    for (const [chat, quoted] of waiting) {
      await tell(chat, { text: LINES.missed }, { quoted })
      await new Promise(resolve => setTimeout(resolve, 1500))
    }
  }, 6000)
}

/** Keeps what's only in memory. A full phone is no reason to crash. */
function keep() {
  try {
    if (online) away.beat()
    activity.save()
    stones.save()
    usage.save()
    waits.save()
  } catch (error) {
    console.error('Could not save:', error.message)
    trouble.failed('saving', error)
  }
}
setInterval(keep, 30_000).unref()

/** On a normal stop, chats that are in the middle of a conversation hear about it first. */
/** The bot's own health, for the live page. */
const liveBot = () => ({
  online, since: online ? connectedAt : 0, startedAt: Math.round(Date.now() - process.uptime() * 1000), version: update.current().slice(0, 7), node: process.version,
  memoryMb: Math.round(process.memoryUsage().rss / 1e6), battery: batteryLevel(), groups: state.groups().length,
  lastReplyAt: Math.max(0, ...talkedAt.values()), limited: limitedUntil() > Date.now()
})
const live = createLive({ ...config.live, snapshot: () => snapshotOf({ bot: liveBot(), stones, people, coins, usage, poke, lottery, trouble, activity }) })
live.start()

/** Owner mode on the portfolio: a code to the owner's WhatsApp, then a signed sign-in. Nothing else. */
createPortal({
  ...config.owner, inboxPath: '/api/owner/inbox', line: LINES.ownerCode, owner: true,
  whatsapp: { sendCode: async text => Boolean(online && owner.length && await inTime(tell(owner[0], { text }, {}, { isUrgent: true }), 15_000).catch(() => null)) }
}).start()

/** The owner's hidden page on the live site. */
const portal = createPortal({
  ...config.live, load: () => load.now(), state, nameOf: ids => stones.nameOf(ids) || people.nameOf(ids) || ids.map(id => names.get(id)).find(Boolean) || '',
  whatsapp: {
    sendCode: async text => Boolean(online && owner.length && await inTime(tell(owner[0], { text }, {}, { isUrgent: true }), 15_000).catch(() => null)),
    groups: async () => Object.values(await inTime(sock.groupFetchAllParticipating(), 15_000)).filter(({ isCommunity }) => !isCommunity).map(({ id, subject, participants }) => ({ jid: id, name: subject, people: participants.length })),
    members: async jid => membersOf(await groupMetadata(jid)),
    inviteInfo: async code => { const { id, subject } = await inTime(sock.groupGetInviteInfo(code), 15_000); return { jid: id, name: subject } },
    join: code => inTime(sock.groupAcceptInvite(code), 20_000),
    hello: (jid, text) => tell(jid, { text }),
    findNumber, allIds, leaveBehind,
    forgetTalk: jid => gemini.forget(jid, { keepNotes: true })
  }
})
portal.start()

/** /vibecode: what the owner wants built goes to T3 Code on their computer, and the finished version installs itself. */
const vibe = createVibe({
  ...config.live, store: openStore(path.join(DATA_DIR, 'vibe.json')), current: update.current,
  say: (chat, text) => tell(chat, { text }), update: async () => { let why = ''; const result = await updateBot(async text => { why = text }); return { result, why } }
})
vibe.start()

async function goodbye(code = 143) {
  // The page says it stopped on purpose, instead of waiting to notice it's gone. Sent while everything else is saved.
  const told = Promise.race([live.push({ stopped: true }), new Promise(resolve => setTimeout(resolve, 3000))])
  try {
    activity.save()
    stones.save()
    usage.save()
    waits.save()
    // So the next start knows that nothing went wrong.
    writeFileSync(stoppedFile, '')
  } catch (error) { console.error('Could not save everything:', error.message) }
  const flag = path.join(DATA_DIR, 'updating')
  const updating = existsSync(flag)
  rmSync(flag, { force: true })
  const active = [...talkedAt].filter(([, at]) => Date.now() - at < ACTIVE_MS).sort(([, a], [, b]) => b - a).slice(0, MAX_NOTICES)
  const send = async ([chat]) => {
    const notice = await tell(chat, { text: updating ? LINES.updating : LINES.leaving }, {}, { isUrgent: true })
    if (notice && updating) away.announced({ remoteJid: chat, id: notice.key.id, fromMe: true })
  }
  if (online) {
    away.beat()
    await Promise.race([Promise.all(active.map(send)), new Promise(resolve => setTimeout(resolve, 5000))])
  }
  await told
  process.exit(code)
}
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => goodbye())

/** Anyone can call themselves anything, so a name is cut down to one short plain line. */
const cleanName = name => graphemes((name ?? '').replace(/(?![\u200c\u200d])[\p{C}\p{Zl}\p{Zp}\[\]{}<>:"`\n]/gu, ' ').replace(/\s+/g, ' ').trim()).slice(0, 25).join('')

const noticed = new Recent()
/** What the bot does with every message in a registered group, even ones that aren't for it: count it, look out for people who are away, and take guesses
 * while a game is on. Returns whether it was a guess, which is then answered. */
function notice({ key, message, pushName }, sentAt, tooOld) {
  const chat = key.remoteJid
  const change = normalizeMessageContent(message)?.protocolMessage
  if (change?.key?.id && change.type === proto.Message.ProtocolMessage.Type.REVOKE) photos.remove(chat, change.key.id)
  if (!isGroup(chat ?? '') || !state.isGroupOn(chat)) return false
  if (change?.key?.id && change.type === proto.Message.ProtocolMessage.Type.REVOKE) { seenTexts.remove(chat, change.key.id, userIds(key.participant, key.participantAlt)); lore.forget(chat, change.key.id) }
  if (key.fromMe || noticed.has(key.id) || isExtraCopy(message)) return false
  if (change?.editedMessage && change.key?.id) {
    const { text: now } = readMessage(change.editedMessage)
    if (now) seenTexts.edit(chat, change.key.id, userIds(key.participant, key.participantAlt), now)
    if (now) { fuse.edited(chat, change.key.id, now); lore.forget(chat, change.key.id, userIds(key.participant, key.participantAlt)) }
    return false
  }
  const reaction = normalizeMessageContent(message)?.reactionMessage
  if (reaction?.key?.id) {
    const reactor = userIds(key.participant, key.participantAlt)
    const who = cleanName(pushName)
    fuse.reacted(chat, reactor, reaction.key.id, reaction.text ?? '')
    // Anyone may be asked, so anyone may answer.
    const answered = tooOld ? null : people.answer(chat, reactor, people.readReaction(reaction.text ?? ''), reaction.key.id, who.replace(/[*_~`]/g, '').trim())
    if (answered) inOrder(chat, () => tell(chat, answerLine(answered)))
    // Only people who may use the bot can play, and one from before the bot was away would count as still wanting to.
    if (!tooOld && (state.isOpen(chat) || state.isRegistered(reactor) || reactor.some(id => owner.includes(id)))) for (const game of [flags.race, pokeGuess.race, pokeZoom.race, closest.race, math.race, scramble.race, bomb, imposter, ttt, penalty, horse, roulette, crashes, sketch, survive]) game.reacted(chat, reactor, who, reaction.key.id, reaction.text ?? '')
    return false
  }
  const { text, media, context } = readMessage(message)
  if (!text && !media) {
    // A file, a poll or a location has no text, but whoever sends one is back.
    const sender = userIds(key.participant, key.participantAlt)
    if (Object.keys(normalizeMessageContent(message) ?? {}).some(kind => /^(?:document|pollCreation|location|liveLocation|contact|contactsArray|event|image|video|audio)Message/.test(kind))) inOrder(chat, async () => {
      const line = checkAfk({ chat, sender, about: [], quiet: tooOld })
      if (line) await tell(chat, { text: line }, { quoted: { key, message } })
    })
    return false
  }
  noticed.set(key.id, true)
  const sender = userIds(key.participant, key.participantAlt)
  if (text) seenTexts.add(chat, key.id, { ids: sender, text, at: sentAt, ...(context?.expiration && { keepFor: context.expiration * 1000 }) })
  // The bot that runs #fuse gets its answers from here, and never a reply from the AI. Two bots chatting would go on forever.
  if (!tooOld && text && fuse.saw(chat, {
    sender, text, mentions: userIds(...(context?.mentionedJid ?? [])), isOwner: sender.some(id => owner.includes(id)),
    key: { remoteJid: chat, id: key.id, fromMe: false, participant: key.participant }
  })) return true
  const mayPlay = state.isOpen(chat) || state.isRegistered(sender) || sender.some(id => owner.includes(id))
  // Whatever else it is, a guess or just talking: saying the word costs. Commands and what somebody else wrote don't count.
  const caught = !tooOld && text && mayPlay && !context?.isForwarded && !text.startsWith('/') ? taboo.hear(chat, sender, text) : null
  if (caught) inOrder(`bomb ${chat}`, () => tell(chat, { text: LINES.tabooCaught(tag(sender[0]), caught.word, caught.paid), mentions: [sender[0]] }, { quoted: { key, message } }))
  // A number that answers somebody else's message isn't a move.
  const isForOthers = Boolean(context?.stanzaId) && !userIds(context.participant).some(id => userIds(sock.user.id, sock.user.lid).includes(id)), isPlain = !tooOld && !media && !isForOthers
  const isNumber = isPlain && mayPlay && closest.isGuess(chat, withoutTag(text, userIds(sock.user.id, sock.user.lid)))
  const isSum = isPlain && mayPlay && math.isGuess(chat, withoutTag(text, userIds(sock.user.id, sock.user.lid)))
  const isClue = isPlain && mayPlay && imposter.isInput(chat, sender, withoutTag(text, userIds(sock.user.id, sock.user.lid)))
  if (isClue || (isPlain && mayPlay && ttt.isMove(chat, sender, withoutTag(text, userIds(sock.user.id, sock.user.lid))))) {
    wroteAt.set(chat, Date.now())
    const emoji = (isClue ? imposter.play : ttt.move).call(isClue ? imposter : ttt, chat, sender, withoutTag(text, userIds(sock.user.id, sock.user.lid)))
    if (emoji) inOrder(`bomb ${chat}`, () => tell(chat, { react: { text: emoji, key } }))
    return true
  }
  const asMove = withoutTag(text, userIds(sock.user.id, sock.user.lid))
  const table = isPlain && mayPlay ? [roulette, crashes, sketch].find(game => game.isMove(chat, sender, asMove)) : null
  if (table) {
    wroteAt.set(chat, Date.now())
    const emoji = table.move(chat, sender, asMove)
    if (emoji) inOrder(`bomb ${chat}`, () => tell(chat, { react: { text: emoji, key } }))
    return true
  }
  // An answer to someone's own /job, unless it's their turn in a game that takes the same words or numbers.
  if (isPlain && mayPlay && jobs.isMove(chat, sender, asMove) && !(isNumber && closest.race.isIn(chat, sender)) && !(isSum && math.race.isIn(chat, sender)) && !bomb.isInput(chat, sender, asMove)) {
    wroteAt.set(chat, Date.now())
    const { text: line, emoji } = jobs.move(chat, sender, asMove)
    inOrder(`bomb ${chat}`, () => tell(chat, line ? { text: line } : { react: { text: emoji, key } }, line ? { quoted: { key, message } } : undefined))
    return true
  }
  // Someone who plays /closest means that one, even with a /poke screen open. Until they've answered.
  const move = isPlain && mayPlay && !(isNumber && closest.race.isIn(chat, sender) && !closest.race.hasSaid(chat, sender)) && !(isSum && math.race.isIn(chat, sender)) ? poke.isInput(chat, sender, text) : null
  if (move) {
    // Playing isn't talking, so it doesn't count for /top.
    if (needsBreak(chat)) return true
    poke.hear(move)
    const leave = pace.enter(chat)
    inOrder(chat, async () => {
      try {
        const view = await poke.play(chat, sender, text, move).then(view => { trouble.worked('/poke'); return view }, error => {
          console.error('Poke failed:', error.message)
          trouble.failed('/poke', error, { where: placeOf(chat), needs: error.isLoading || isOffline(error) ? 3 : 1 })
          return { text: error.isLoading ? LINES.pokeLoading : LINES.pokeOffline }
        })
        if (view) await showScreen(chat, view, { key, message })
      } finally { leave() }
      stones.check(chat, sender, cleanName(pushName))
    })
    return true
  }
  if (!tooOld && !media && mayPlay && bomb.isInput(chat, sender, withoutTag(text, userIds(sock.user.id, sock.user.lid)))) {
    wroteAt.set(chat, Date.now())
    // Not awaited: looking twice at one answer shouldn't hold up anything else.
    Promise.resolve(bomb.play(chat, sender, cleanName(pushName), withoutTag(text, userIds(sock.user.id, sock.user.lid))))
      .then(emoji => { if (emoji) inOrder(`bomb ${chat}`, () => tell(chat, { react: { text: emoji, key } })) })
    return true
  }
  if (!tooOld) {
    wroteAt.set(chat, Date.now())
  }
  activity.count(chat, sender, cleanName(pushName), sentAt)
  if (mayPlay) {
    mark(chat, sender, cleanName(pushName), 'messages')
    const hour = new Date(sentAt).getHours()
    if (hour >= 2 && hour < 5) mark(chat, sender, cleanName(pushName), 'night')
  }

  const said = withoutTag(text, userIds(sock.user.id, sock.user.lid))
  const command = readCommand(said)?.name
  const about = userIds(...(context?.mentionedJid ?? []), context?.stanzaId && context.participant)
  inOrder(chat, async () => {
    const line = checkAfk({ chat, sender, about, command, quiet: tooOld })
    if (line) await tell(chat, { text: line }, { quoted: { key, message } })
  })

  // Only people who may use the bot can play, like with everything else.
  if (!tooOld && media?.kind === 'image' && mayPlay) photos.add(chat, personOf(sender), media, key.id)
  if (tooOld || media || !mayPlay) return false
  const player = cleanName(pushName).replace(/[*_~`]/g, '').trim() || 'someone'
  if (isNumber) {
    // Everyone's number shows up when the round is over, so nothing is sent for each of them.
    closest.guess(chat, sender, said)
    return true
  }
  if (isSum) {
    const line = playMath({ math, chatId: chat, sender, name: cleanName(pushName), text: said })
    if (line) inOrder(`bomb ${chat}`, () => tell(chat, { text: line }, { quoted: { key, message } }))
    return true
  }
  if (scramble.isGuess(chat, said)) {
    const line = playScramble({ scramble, chatId: chat, sender, name: cleanName(pushName), text: said })
    if (line) inOrder(`bomb ${chat}`, () => tell(chat, { text: line }, { quoted: { key, message } }))
    return true
  }
  if (wyr.guess(chat, sender, player, said)) {
    inOrder(`bomb ${chat}`, () => tell(chat, { react: { text: '🔒', key } }))
    return true
  }
  if (dice.isMove(chat, sender, said)) {
    const line = dice.move(chat, sender, said)
    if (line) inOrder(`bomb ${chat}`, () => tell(chat, { text: line }, { quoted: { key, message } }))
    return true
  }
  if (hangman.isGuess(chat, said)) {
    inOrder(chat, async () => {
      const line = playGuess({ hangman, coins, chatId: chat, sender, name: cleanName(pushName), text: said, mark })
      if (line) await tell(chat, { text: line }, { quoted: { key, message } })
    })
    return true
  }
  const quiz = [pokeGuess, pokeZoom].find(each => each.isGuess(chat, said))
  if (quiz) {
    const result = playPokeGuess({ pokeGuess: quiz, chatId: chat, sender, name: cleanName(pushName), text: said })
    if (result) inOrder(`bomb ${chat}`, () => tell(chat, result, { quoted: { key, message } }))
    return true
  }
  if (!flags.isGuess(chat, said)) return false
  const line = playFlag({ flags, coins, chatId: chat, sender, name: cleanName(pushName), text: said, mark })
  if (line) inOrder(`bomb ${chat}`, () => tell(chat, { text: line }, { quoted: { key, message } }))
  return true
}

/** What someone sends the bot in private for a game: a number for their /poke journey, or an answer for a game that runs in a group. Returns whether it was that. */
function playInPrivate({ key, message, pushName }) {
  const jid = key.remoteJid ?? ''
  if (key.fromMe || isGroup(jid)) return false
  const { text, media } = readMessage(message)
  if (!text || media) return false
  const ids = userIds(jid, key.remoteJidAlt), forWord = imposter.heard(ids, text) ?? sketch.heard(ids, text) ?? penalty.heard(ids, text) ?? survive.heard(ids, text)
  if (forWord) {
    inOrder(jid, () => tell(jid, { text: forWord }))
    return true
  }
  const move = poke.isInput(jid, ids, text)
  if (move) {
    poke.hear(move)
    const leave = pace.enter(jid)
    inOrder(jid, async () => {
      try {
        const view = await poke.play(jid, ids, text, move).then(view => { trouble.worked('/poke'); return view }, error => {
          console.error('Poke failed:', error.message)
          trouble.failed('/poke', error, { where: placeOf(jid), needs: error.isLoading || isOffline(error) ? 3 : 1 })
          return { text: error.isLoading ? LINES.pokeLoading : LINES.pokeOffline }
        })
        if (view) await showScreen(jid, view, { key, message })
      } finally { leave() }
      // Stones it earned are told where the big moments are.
      const group = poke.groupOf(ids)
      stones.check(group && state.isGroupOn(group) ? group : jid, ids, cleanName(pushName))
    })
    return true
  }
  const line = wyr.answer(ids, text)
  if (line) inOrder(jid, () => tell(jid, { text: line }))
  return Boolean(line)
}

/** One thing at a time per line, so replies stay in order. `chat` is a chat, or a line of it like "talk 1@g.us". */
function inOrder(chat, work) {
  queues.set(chat, (queues.get(chat) ?? Promise.resolve()).then(work).catch(error => {
    console.error('Could not reply:', error.message)
    trouble.failed(isOffline(error) ? 'internet' : 'replying', error, { where: placeOf(chat.replace(/^(?:bomb|mod|slow|talk|remind) /, '')), needs: isOffline(error) ? Infinity : 1 })
  }))
}

const power = createPower({ state })

/** Looks at one message that came in, and answers it when it's for the bot. */
function receive(message) {
  const { key } = message
  complete(key)
  const joined = joinedIn(message)
  // After a break, everyone who joined in the meantime comes in at once. They've settled in by now.
  if (joined.length && Date.now() - Number(message.messageTimestamp) * 1000 < MAX_AGE_SECONDS * 1000) welcome(key.remoteJid, joined)
  if (!message.message || sent.has(key.id) || seen.has(key.id)) return
  const sentAt = Number(message.messageTimestamp) * 1000
  const tooOld = Date.now() - sentAt > MAX_AGE_SECONDS * 1000
  if (!key.fromMe && /@(?:lid|s\.whatsapp\.net)$/.test(key.remoteJid ?? '')) wrotePrivately(userIds(key.remoteJid, key.remoteJidAlt))
  // Switched off, nothing below sees the message: no commands, games or chatting.
  if (tooOld && state.isOff()) return
  const held = !tooOld && !isExtraCopy(message.message) && power({
    key, message: message.message, me: sock.user, owner,
    isGroupOn: state.isGroupOn(key.remoteJid), isOpen: state.isOpen(key.remoteJid),
    isRegistered: state.isRegistered, isPlayer: ids => poke.isKnown(ids), isBotMessage: id => sent.has(id)
  })
  if (held) {
    seen.set(key.id, true)
    if (held.text) inOrder(key.remoteJid, () => tell(key.remoteJid, { text: held.text }, { quoted: message }))
    return
  }
  if (notice(message, sentAt, tooOld) || (!tooOld && playInPrivate(message))) {
    seen.set(key.id, true)
    return
  }
  if (tooOld && !away.missed(sentAt)) return

  const name = cleanName(message.pushName)
  if (name && state.isGroupOn(key.remoteJid)) for (const id of userIds(key.participant, key.participantAlt)) names.set(id, name)

  const request = evaluate({
    key,
    message: message.message,
    me: sock.user,
    owner,
    isGroupOn: state.isGroupOn(key.remoteJid),
    isOpen: state.isOpen(key.remoteJid),
    isRegistered: state.isRegistered,
    isPlayer: ids => poke.isKnown(ids),
    isBotMessage: id => sent.has(id)
  })
  if (!request) return
  seen.set(key.id, true)
  if (tooOld) {
    if (request.admin || (request.addressed && request.allowed)) apologise(key.remoteJid, message)
    return
  }
  if (!isGroup(key.remoteJid) && request.sender) {
    const { media, text } = readMessage(message.message)
    const person = personOf(request.sender)
    if (media?.kind === 'image') {
      photos.add(key.remoteJid, person, media, key.id)
      if (!text && photos.isCollecting(key.remoteJid, person)) return
    }
  }
  request.name = name
  const quoted = request.quotedAuthor ?? []
  request.quotedName = request.quotedKey?.fromMe ? 'your own' : quoted.map(id => names.get(id)).find(Boolean) ?? ''

  // Whoever runs things always gets through.
  const goesFirst = request.admin || request.isOwner || FOR_ADMINS.has(request.command?.name)
  if (!goesFirst && needsBreak(key.remoteJid, request.addressed && request.allowed)) return
  const leave = pace.enter(key.remoteJid)
  // Someone has to be able to mute a group while the bot is still busy with everyone's answers, and a song, a sticker or the AI
  // shouldn't keep everyone else in the chat waiting. The owner's setup commands go first as well.
  const lane = request.admin ? 'quick' : laneOf(request.command?.name)
  const job = load.enter({ isSlow: lane === 'slow' })
  inOrder(lane === 'quick' ? key.remoteJid : `${lane} ${key.remoteJid}`, () => { job.begin(); return respond(message, request).finally(() => { leave(); job.end() }) })
}
sock.ev.on('messages.upsert', ({ messages }) => {
  for (const message of messages) {
    // One message nobody thought of shouldn't cost the others their answer.
    try { receive(message) } catch (error) { console.error('Could not read a message:', error.message); trouble.failed('reading messages', error) }
  }
})

// Once linked, the socket reconnects by itself. This only fails when linking did not finish or WhatsApp refused.
try {
  await sock.connect()
} catch (error) {
  console.error(auth.creds.account ? `Could not connect: ${error.message}` : 'Not linked in time. Run npm start again for a new code.')
  process.exit(NEEDS_YOU)
}
