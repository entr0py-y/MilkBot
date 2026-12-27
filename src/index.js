import { existsSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import makeWASocket, { DisconnectReason, generateMessageIDV2, makeCacheableSignalKeyStore, normalizeMessageContent, proto, useSqliteAuthState } from 'baileys'
import pino from 'pino'
import qrcode from 'qrcode-terminal'
import { createActivity, dayOf } from './activity.js'
import { createAct } from './act.js'
import { runAdmin } from './admin.js'
import { createAfk } from './afk.js'
import { createAway } from './away.js'
import { createBackup } from './backup.js'
import { createBomb } from './bomb.js'
import { createBot } from './bot.js'
import { config, DATA_DIR } from './config.js'
import { createFlags } from './flags.js'
import { createFuse } from './fuse.js'
import { createGemini } from './gemini.js'
import { createHangman } from './hangman.js'
import { createLimit } from './limit.js'
import { createLore } from './lore.js'
import { createMemory } from './memory.js'
import { awardsOf, greeting, momentAt } from './newyear.js'
import { createPhotos } from './photos.js'
import { personOf, playFlag, playGuess, playWho } from './play.js'
import { buildRecap, isRecapTime } from './recap.js'
import { createPoke } from './poke.js'
import { createPokedata } from './pokedata.js'
import { createSeen } from './seen.js'
import { createState } from './state.js'
import { createPortraits } from './cardart.js'
import { claimCard, claimOf, dealCard, pickStat } from './cardgame.js'
import { createCards } from './cards.js'
import { createCoins } from './coins.js'
import { readCommand } from './commands.js'
import { openStore } from './store.js'
import { evaluate, isExtraCopy, readMessage, userIds, withoutTag } from './trigger.js'
import { createStones } from './stones.js'
import { createUpdate, RESTART } from './update.js'
import { LINES } from './voice.js'
import { createWhoSaid } from './whosaid.js'
import { createWyr } from './wyr.js'

const MAX_AGE_SECONDS = 120
const ACTIVE_MS = 5 * 60_000
const MAX_NOTICES = 5
// The login service restarts the bot after a crash, but not after exit code 0. Problems that need a person
// end with 0, so it never asks WhatsApp for pairing codes over and over.
const NEEDS_YOU = 0

if (!config.apiKey) {
  console.error('GEMINI_API_KEY is missing. Copy .env.example to .env and fill it in.')
  process.exit(NEEDS_YOU)
}

const logger = pino({ level: 'error' })
const state = createState()
const gemini = createGemini(undefined, undefined, undefined, createMemory())
const activity = createActivity()
const checkAfk = createAfk({ state })
const coins = createCoins()
const hangman = createHangman({ store: openStore(path.join(DATA_DIR, 'hangman.json')) })
const backup = createBackup()
const update = createUpdate()
const photos = createPhotos()
const seenTexts = createSeen()
const flags = createFlags()
const whoSaid = createWhoSaid()
const pay = (jid, ids, amount) => coins.earn(jid, ids, amount, dayOf(Date.now())).paid
const lore = createLore({ store: openStore(path.join(DATA_DIR, 'lore.json')) })
// Games against the clock have their own queue, so a slow answer to something else can't make anyone run out of time.
const sayInGame = (jid, text) => inOrder(`bomb ${jid}`, () => tell(jid, { text }))
const act = createAct({ say: sayInGame, pay })
const wyr = createWyr({ say: sayInGame, pay })
const bomb = createBomb({
  say: (jid, content) => new Promise(resolve => inOrder(`bomb ${jid}`, async () => resolve(await tell(jid, content)))),
  pay,
  check: (category, answer) => gemini.isOne(category, answer)
})
const fuse = createFuse({
  say: async (jid, text) => (await tell(jid, { text }))?.key.id,
  react: (jid, key, text) => tell(jid, { react: { text, key } }),
  ask: request => gemini.nameOne(request)
})
/** Counts towards someone's stones. */
const mark = (...about) => stones.mark(...about)
const poke = createPoke({
  data: createPokedata(), store: openStore(path.join(DATA_DIR, 'poke.json')), coins, today: () => dayOf(Date.now()), mark,
  announce: (jid, text) => inOrder(jid, () => tell(jid, { text }))
})
const cards = createCards({
  store: openStore(path.join(DATA_DIR, 'cards.json')), coins, today: () => dayOf(Date.now()), mark,
  announce: (jid, text) => inOrder(jid, () => tell(jid, { text }))
})
const portrait = createPortraits()
/** New stones that still have to be announced, by group and person. One action can earn several, and they go into one message. */
const found = new Map()
const stones = createStones({
  store: openStore(path.join(DATA_DIR, 'stones.json')), today: () => dayOf(Date.now()),
  lookUp(chat, ids) {
    const own = cards.collection(chat, ids), of = verse => own.filter(({ hero }) => hero.verse === verse).length, withStars = stars => own.filter(({ hero }) => hero.stars === stars).length
    return {
      heroes: own.length, fives: withStars(5), sixes: withStars(6), both: Math.min(of('Marvel'), of('DC')), level: Math.max(0, ...own.map(({ level }) => level)),
      royal: cards.hasDeck(chat, ids) ? cards.deck(chat, ids).filter(({ hero }) => hero.stars >= 5).length : 0,
      coins: coins.balance(chat, ids), streak: coins.get(chat, ids, 'streak') ?? 0, ...poke.progress(chat, ids)
    }
  },
  earned(chat, name, fresh) {
    const key = `${chat} ${name}`, waiting = found.get(key)
    if (waiting) return waiting.push(...fresh)
    found.set(key, [...fresh])
    // After whatever earned them has been answered.
    inOrder(chat, async () => { const all = found.get(key); found.delete(key); await tell(chat, { text: LINES.stoneNew(name, all) }) })
  }
})
const handle = createBot({ gemini, state, activity, coins, hangman, flags, whoSaid, act, wyr, lore, bomb, fuse, photos, poke, cards, portrait, stones, limit: createLimit(), adminLimit: createLimit({ max: 12 }) })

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
/** Ids of what the bot sent in each chat since it started, oldest first. */
const sentIn = new Map()
const queues = new Map()
const away = createAway()
/** When the bot last answered in each chat. */
const talkedAt = new Map()
const missed = new Map()
let online = false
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
  sock.ev.on(event, update => { for (const { id } of [update].flat()) groups.delete(id) })
}

let pairing = false
sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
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
    away.cameBack()
    for (const key of away.takeNotices()) tell(key.remoteJid, { text: LINES.back, edit: key })
    const updated = update.outcome()
    if (updated && owner.length) tell(owner[0], { text: updated.worked ? LINES.updateWorked(updated.title) : LINES.updateFailed(updated.title) })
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

async function groupMetadata(jid) {
  if (!groups.has(jid)) groups.set(jid, await sock.groupMetadata(jid))
  return groups.get(jid)
}

/** Every member as a list of their ids, without the bot itself and its owner. */
function membersOf({ participants }) {
  const own = [...userIds(sock.user.id, sock.user.lid), ...owner]
  return participants.map(({ id, lid, phoneNumber }) => userIds(id, lid, phoneNumber)).filter(ids => ids.length && !ids.some(id => own.includes(id)))
}

const isGroup = jid => jid.endsWith('@g.us')

/** Who is in a group and who runs it. Always fresh, because someone may just have become an admin. */
async function groupInfo(chat) {
  const { participants } = await sock.groupMetadata(chat)
  const ids = person => userIds(person.id, person.lid, person.phoneNumber)
  const isAdmin = wanted => participants.some(person => person.admin && ids(person).some(id => wanted.includes(id)))
  const mine = userIds(sock.user.id, sock.user.lid)
  const find = id => participants.find(person => ids(person).includes(id))?.id
  const isBoss = id => participants.some(person => ids(person).includes(id) && ids(person).some(own => owner.includes(own)))
  const others = participants.filter(person => !ids(person).some(id => mine.includes(id)))
  return { isAdmin, isBoss, find, members: others.map(({ id }) => id), people: others.map(ids), botIsAdmin: isAdmin(mine) }
}

let heavy = false
/** Something that takes a while, next to everything else. One at a time, because it's a phone. Returns whether it could start. */
function inBackground(work) {
  if (heavy) return false
  heavy = true
  Promise.resolve().then(work).catch(error => console.error('Could not finish something:', error.message)).finally(() => { heavy = false })
  return true
}

let updating = false
/** Gets the newest version and restarts into it. The launcher goes back if it doesn't start. */
async function updateBot(say) {
  if (updating) return say(LINES.updateBusy)
  updating = true
  try {
    const found = await update.check()
    if (!found) return await say(LINES.updateNone)
    await say(LINES.updateFound(found.title))
    await update.install(found)
  } catch (error) {
    console.error('Update failed:', error.message)
    return await say(error.needsSetup ? LINES.updateSetup : LINES.updateBroken)
  } finally {
    updating = false
  }
  writeFileSync(path.join(DATA_DIR, 'updating'), '')
  // Not awaited: this answer has to finish first, or its own message would wait for the restart.
  setTimeout(() => goodbye(RESTART), 500)
}

async function sendBackup() {
  const { name, content } = backup.make()
  await tell(owner[0], { document: Buffer.from(content), fileName: name, mimetype: 'application/json', caption: LINES.backupCaption })
}

/** Things that happen by the clock: a backup every day, and on Sunday evening the recap in each group and the backup in the owner's chat. */
let working = false
async function routine() {
  if (!online || working) return
  working = true
  try {
    if (backup.isDue()) backup.make()
    if (!isRecapTime(Date.now())) return
    const today = dayOf(Date.now())
    if (owner.length && state.recapOf('owner').last !== today) {
      state.setRecap('owner', { last: today })
      await sendBackup()
    }
    for (const { jid } of state.groups()) {
      const { off, last } = state.recapOf(jid)
      if (off || last === today) continue
      // One group that can't be read, maybe because the bot was removed, shouldn't cost the others theirs.
      const info = await groupInfo(jid).catch(() => null)
      if (!info) continue
      const recap = buildRecap({ chat: jid, people: info.people, activity, coins })
      state.setRecap(jid, { last: today })
      if (!recap) continue
      await tell(jid, recap)
      await new Promise(resolve => setTimeout(resolve, 5000))
    }
  } catch (error) {
    console.error('Routine failed:', error.message)
  } finally {
    working = false
  }
}
setInterval(routine, 60_000).unref()

/** Sends the next hero in every group that is due for one. */
function dealCards() {
  if (!online) return
  for (const chat of cards.due()) {
    if (!state.isGroupOn(chat)) continue
    inOrder(chat, async () => { if (cards.due().includes(chat)) await tell(chat, await dealCard({ cards, portrait, chat })) })
  }
}
setInterval(dealCards, 15_000).unref()

const awards = async chat => awardsOf({ chat, people: (await groupInfo(chat)).people, activity, cards, coins, stones, poke })
/** When someone last wrote in each group, since the bot started. */
const wroteAt = new Map()
/** On New Year's Eve: a word an hour and five minutes before, and at midnight the awards and a mythic hero. Looks every second, to be on time. */
function celebrate() {
  const moment = online && momentAt(Date.now())
  if (!moment) return
  const { key, year } = moment, what = `${year} ${key}`
  for (const { jid } of state.groups()) {
    // Groups that don't want the weekly recap don't want this either.
    if (state.hadNewYear(jid, what) || state.recapOf(jid).off) continue
    state.setNewYear(jid, what)
    // The countdown is for people who are there. Midnight is for everyone.
    if (key !== 'midnight' && Date.now() - (wroteAt.get(jid) ?? 0) > 2 * 60 * 60_000) continue
    inOrder(jid, async () => {
      if (key !== 'midnight') return tell(jid, { text: LINES.countdown[key](year) })
      const hero = cards.isOn(jid)
      await tell(jid, greeting({ year, awards: await awards(jid).catch(() => []), hero }))
      if (hero) await tell(jid, await dealCard({ cards, portrait, chat: jid, stars: 6 }))
    })
  }
}
setInterval(celebrate, 1000).unref()

async function respond(message, request) {
  const chat = message.key.remoteJid
  const began = Date.now()
  const language = state.languageOf(chat)
  const spent = { download: 0, send: 0 }
  const timed = async (step, promise) => {
    const start = Date.now()
    try { return await promise } finally { spent[step] += Date.now() - start }
  }
  const metadata = isGroup(chat) ? await groupMetadata(chat) : null

  const send = async (content, { quote = true } = {}) => {
    // Checked right before every send: nothing ever goes to a group that isn't registered.
    // Answers to the owner's commands go to the owner's private chat instead.
    const silenced = isGroup(chat) && !state.isGroupOn(chat)
    if (silenced && !(request.admin && owner.length)) return
    const jid = silenced ? owner[0] : chat

    // The id is recorded before sending, so the bot never reacts to its own message.
    const messageId = generateMessageIDV2(sock.user.id)
    sent.set(messageId, undefined)
    const result = await timed('send', sock.sendMessage(jid, content, { messageId, ...(!silenced && quote && { quoted: message }) }))
    sent.set(messageId, result?.message)
    if (!silenced) sentIn.set(chat, [...(sentIn.get(chat) ?? []), messageId].slice(-50))
  }
  // What commands like /delete and /tagall need to know about, and do in, this chat.
  const chatTools = {
    isGroup: isGroup(chat),
    lastSent: count => (sentIn.get(chat) ?? []).slice(-count).reverse().map(id => ({ remoteJid: chat, id, fromMe: true })),
    async remove(key) {
      if (isGroup(chat) && !state.isGroupOn(chat)) return
      await sock.sendMessage(chat, { delete: key })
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
    messages: () => seenTexts.list(chat),
    reveal: (original, text) => reveal(chat, original, text),
    /** Texts one person in private. Returns nothing when that didn't work. The phone number is the id WhatsApp has known the longest. */
    dm: (ids, text) => tell(ids.find(id => id.endsWith('@s.whatsapp.net')) ?? ids[0], { text }),
    /** Sends something as a reply to an earlier message instead of the command. */
    sendOnto: ({ id, fromMe, participant }, text, content) => tell(chat, content, { quoted: { key: { remoteJid: chat, id, fromMe, participant }, message: { conversation: text } } }),
    botName: cleanName(sock.user.name) || 'me',
    me: userIds(sock.user.id, sock.user.lid),
    /** Someone's profile picture, or null when they have none, hide it, or WhatsApp is slow about it. */
    async photoOf(id) {
      try {
        const url = await sock.profilePictureUrl(id, 'preview', 3000)
        if (!url || !new URL(url).hostname.endsWith('.whatsapp.net')) return null
        const response = await fetch(url, { signal: AbortSignal.timeout(3000), redirect: 'error' })
        const data = response.ok ? Buffer.from(await response.arrayBuffer()) : null
        return data && data.length < 1_000_000 ? data : null
      } catch {
        return null
      }
    },
    async setMuted(on) {
      if (state.isGroupOn(chat)) await sock.groupSettingUpdate(chat, on ? 'announcement' : 'not_announcement')
    },
    sendBackup,
    inBackground,
    /** What the midnight message would look like now. */
    newYear: async () => greeting({ year: new Date().getFullYear() + 1, awards: await awards(chat), hero: cards.isOn(chat), nameOf: ids => activity.nameOf(chat, ids) }).text,
    update: updateBot,
    show: view => showScreen(chat, view, message),
    group: () => groupInfo(chat)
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
    if (request.admin) await runAdmin({ request, chatId: chat, group: metadata && { jid: chat, name: metadata.subject, members: membersOf(metadata) }, state, send, resolve: allIds, findNumber, cards })
    else await handle({ chatId: chat, request, send, download, chat: chatTools, language, weeb: state.isWeeb(chat) })
    // It copies the language of its own last messages, so after a switch those have to go.
    if (state.languageOf(chat) !== language) gemini.forget(chat)
    if (request.admin && !state.isGroupOn(chat)) activity.drop(chat)
    if (isGroup(chat) && state.isGroupOn(chat) && request.sender) stones.check(chat, request.sender, request.name)
  } catch (error) {
    console.error('Request failed:', error.message)
    const busy = error.status === 429 || error.statusCode === 429
    await send({ text: busy ? LINES.busy : LINES.failed })
  } finally {
    talkedAt.set(chat, Date.now())
    typing('paused')
    const seconds = ms => (ms / 1000).toFixed(1)
    const total = Date.now() - began
    // Times only, never what was said. "arrived" is how old the message was when the bot got to it.
    console.log(`Answered in ${seconds(total)}s: thinking ${seconds(total - spent.send - spent.download)}, download ${seconds(spent.download)}, send ${seconds(spent.send)}, arrived ${seconds(Math.max(0, began - Number(message.messageTimestamp) * 1000))}`)
  }
}

/** Sends something that isn't an answer. Like every send, never to a group that isn't registered. */
async function tell(jid, content, options) {
  if (isGroup(jid) && !state.isGroupOn(jid)) return null
  return sock.sendMessage(jid, content, options).catch(error => { console.error('Could not send a notice:', error.message); return null })
}

/** Ends a round of /whosaid as a reply to the original message, so everyone can look it up. Unless it's been deleted by now. */
const reveal = (chat, { id, ids, text }, line) => tell(chat, { text: line }, seenTexts.find(chat, id)?.deleted ? {}
  : { quoted: { key: { remoteJid: chat, id, fromMe: false, participant: ids[0] }, message: { conversation: text } } })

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

setInterval(() => { if (online) away.beat(); activity.save(); stones.save() }, 30_000).unref()

/** On a normal stop, chats that are in the middle of a conversation hear about it first. */
async function goodbye(code = 143) {
  activity.save()
  stones.save()
  const flag = path.join(DATA_DIR, 'updating')
  const updating = existsSync(flag)
  rmSync(flag, { force: true })
  const active = [...talkedAt].filter(([, at]) => Date.now() - at < ACTIVE_MS).sort(([, a], [, b]) => b - a).slice(0, MAX_NOTICES)
  const send = async ([chat]) => {
    const notice = await tell(chat, { text: updating ? LINES.updating : LINES.leaving })
    if (notice && updating) away.announced({ remoteJid: chat, id: notice.key.id, fromMe: true })
  }
  if (online) {
    away.beat()
    await Promise.race([Promise.all(active.map(send)), new Promise(resolve => setTimeout(resolve, 5000))])
  }
  process.exit(code)
}
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => goodbye())

/** Anyone can call themselves anything, so a name is cut down to one short plain line. */
const cleanName = name => (name ?? '').replace(/[\p{C}\p{Zl}\p{Zp}\[\]{}<>:"`\n]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 25)

const noticed = new Recent()
/** What the bot does with every message in a registered group, even ones that aren't for it: count it, look out for people who are away, and take guesses
 * while a game is on. Returns whether it was a guess, which is then answered. */
function notice({ key, message, pushName }, sentAt, tooOld) {
  const chat = key.remoteJid
  if (!isGroup(chat ?? '') || !state.isGroupOn(chat)) return false
  const change = normalizeMessageContent(message)?.protocolMessage
  if (change?.key?.id && change.type === proto.Message.ProtocolMessage.Type.REVOKE) { seenTexts.remove(chat, change.key.id); lore.forget(chat, change.key.id) }
  if (key.fromMe || noticed.has(key.id) || isExtraCopy(message)) return false
  if (change?.editedMessage && change.key?.id) {
    const { text: now } = readMessage(change.editedMessage)
    if (now) seenTexts.edit(chat, change.key.id, userIds(key.participant, key.participantAlt), now)
    if (now) { fuse.edited(chat, change.key.id, now); lore.forget(chat, change.key.id, userIds(key.participant, key.participantAlt)) }
    // An emoji that turns into a word is still a word.
    if (now && !tooOld && act.isActor(chat, userIds(key.participant, key.participantAlt))) { const line = act.edited(chat, now, seenTexts.find(chat, change.key.id)?.at); if (line) sayInGame(chat, line) }
    return false
  }
  const reaction = normalizeMessageContent(message)?.reactionMessage
  if (reaction?.key?.id) {
    fuse.reacted(chat, userIds(key.participant, key.participantAlt), reaction.key.id, reaction.text ?? '')
    return false
  }
  const { text, media, context } = readMessage(message)
  if (!text && !media) return false
  noticed.set(key.id, true)
  const sender = userIds(key.participant, key.participantAlt)
  if (text) seenTexts.add(chat, key.id, { ids: sender, text, at: sentAt, ...(context?.expiration && { keepFor: context.expiration * 1000 }) })
  // The bot that runs #fuse gets its answers from here, and never a reply from the AI. Two bots chatting would go on forever.
  if (!tooOld && text && fuse.saw(chat, {
    sender, text, mentions: userIds(...(context?.mentionedJid ?? [])), isOwner: sender.some(id => owner.includes(id)),
    key: { remoteJid: chat, id: key.id, fromMe: false, participant: key.participant }
  })) return true
  const mayPlay = state.isOpen(chat) || state.isRegistered(sender) || sender.some(id => owner.includes(id))
  if (!tooOld && !media && mayPlay && poke.isInput(chat, sender, text)) {
    // Playing isn't talking, so it doesn't count for /top.
    inOrder(chat, async () => {
      const view = await poke.play(chat, sender, text).catch(error => { console.error('Poke failed:', error.message); return { text: LINES.pokeOffline } })
      if (view) await showScreen(chat, view, { key, message })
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
    cards.talked(chat)
    // Everyone in the group can play this one, registered or not.
    const guess = media || !cards.isOn(chat) ? null : claimOf(text)
    const line = guess !== null && (/^\s*\//.test(text) || cards.isUnnamed(chat)) ? () => claimCard({ cards, chat, sender, name: cleanName(pushName), guess })
      : !media && cards.isInput(chat, sender, text) ? () => pickStat({ cards, chat, sender, text }) : null
    if (line) {
      inOrder(chat, async () => { const says = line(); if (says) await tell(chat, { text: says }, { quoted: { key, message } }); stones.check(chat, sender, cleanName(pushName)) })
      return true
    }
  }
  activity.count(chat, sender, cleanName(pushName), sentAt)
  mark(chat, sender, cleanName(pushName), 'messages')

  const said = withoutTag(text, userIds(sock.user.id, sock.user.lid))
  const command = readCommand(said)?.name
  const about = userIds(...(context?.mentionedJid ?? []), context?.stanzaId && context.participant)
  inOrder(chat, async () => {
    const line = checkAfk({ chat, sender, about, command, quiet: tooOld })
    if (line) await tell(chat, { text: line }, { quoted: { key, message } })
  })

  // Whoever is acting may only use emojis. Commands are fine, unless the answer is behind them.
  if (!tooOld && act.isActor(chat, sender) && (!command || act.isSpoiled(chat, said))) {
    const line = act.perform(chat, said, Boolean(media))
    if (line) sayInGame(chat, line)
    // Never on to the AI, which would guess along.
    return true
  }
  // Only people who may use the bot can play, like with everything else.
  if (!tooOld && media?.kind === 'image' && mayPlay) photos.add(chat, personOf(sender), media)
  if (tooOld || media || !mayPlay) return false
  const player = cleanName(pushName).replace(/[*_~`]/g, '').trim() || 'someone'
  const guessed = act.guess(chat, sender, player, said)
  if (guessed) {
    inOrder(`bomb ${chat}`, () => tell(chat, { text: guessed }, { quoted: { key, message } }))
    return true
  }
  if (wyr.guess(chat, sender, player, said)) {
    inOrder(`bomb ${chat}`, () => tell(chat, { react: { text: '🔒', key } }))
    return true
  }
  if (whoSaid.isGuess(chat, sender, said)) {
    inOrder(chat, async () => {
      const played = playWho({ whoSaid, coins, chatId: chat, sender, name: cleanName(pushName), text: said })
      if (played?.wrong) await tell(chat, { react: { text: '❌', key } })
      else if (played) await reveal(chat, played.message, played.line)
    })
    return true
  }
  const play = flags.isGuess(chat, said) ? () => playFlag({ flags, coins, chatId: chat, sender, name: cleanName(pushName), text: said, mark })
    : hangman.isGuess(chat, said) ? () => playGuess({ hangman, coins, chatId: chat, sender, name: cleanName(pushName), text: said, mark })
      : null
  if (!play) return false
  inOrder(chat, async () => {
    const line = play()
    if (line) await tell(chat, { text: line }, { quoted: { key, message } })
  })
  return true
}

/** What someone sends the bot in private for a game that runs in a group. Returns whether it was that. */
function playInPrivate({ key, message }) {
  const jid = key.remoteJid ?? ''
  if (key.fromMe || isGroup(jid)) return false
  const { text, media } = readMessage(message)
  if (!text || media) return false
  const ids = userIds(jid, key.remoteJidAlt), line = act.skip(ids, text) ?? wyr.answer(ids, text)
  if (line) inOrder(jid, () => tell(jid, { text: line }))
  return Boolean(line)
}

/** One thing at a time per chat, so replies stay in order. */
function inOrder(chat, work) {
  queues.set(chat, (queues.get(chat) ?? Promise.resolve()).then(work).catch(error => console.error('Could not reply:', error.message)))
}

sock.ev.on('messages.upsert', ({ messages }) => {
  for (const message of messages) {
    const { key } = message
    if (!message.message || sent.has(key.id) || seen.has(key.id)) continue
    const sentAt = Number(message.messageTimestamp) * 1000
    const tooOld = Date.now() - sentAt > MAX_AGE_SECONDS * 1000
    if (notice(message, sentAt, tooOld) || (!tooOld && playInPrivate(message))) {
      seen.set(key.id, true)
      continue
    }
    if (tooOld && !away.missed(sentAt)) continue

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
      isCardOn: cards.isOn(key.remoteJid),
      isBotMessage: id => sent.has(id)
    })
    if (!request) continue
    seen.set(key.id, true)
    if (tooOld) {
      if (request.addressed && request.allowed) apologise(key.remoteJid, message)
      continue
    }
    if (!isGroup(key.remoteJid) && request.sender) {
      const { media, text } = readMessage(message.message)
      const person = personOf(request.sender)
      if (media?.kind === 'image') {
        photos.add(key.remoteJid, person, media)
        if (!text && photos.isCollecting(key.remoteJid, person)) continue
      }
    }
    request.name = name
    const quoted = request.quotedAuthor ?? []
    request.quotedName = request.quotedKey?.fromMe ? 'your own' : quoted.map(id => names.get(id)).find(Boolean) ?? ''

    inOrder(key.remoteJid, () => respond(message, request))
  }
})

// Once linked, the socket reconnects by itself. This only fails when linking did not finish or WhatsApp refused.
try {
  await sock.connect()
} catch (error) {
  console.error(auth.creds.account ? `Could not connect: ${error.message}` : 'Not linked in time. Run npm start again for a new code.')
  process.exit(NEEDS_YOU)
}
