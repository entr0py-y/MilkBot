import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import http from 'node:http'
import https from 'node:https'
import { changeMode, modesOf } from './groups.js'
import { userIds } from './trigger.js'
import { LINES } from './voice.js'

const CODE_MS = 5 * 60_000, MAX_TRIES = 5
/** Someone else pressing the button shouldn't fill the owner's chat. */
const CODE_GAP_MS = 30_000, CODES_A_DAY = 6, DAY_MS = 86_400_000
/** How long a link from /mod works. */
const LINK_MS = 10 * 60_000
/** A sign-in ends after this long without doing anything, or after this long at all. */
const IDLE_MS = 60 * 60_000, SESSION_MS = 12 * 60 * 60_000
/** WhatsApp bans numbers that join one group after another. */
const JOINS_AN_HOUR = 5
/** How long the list of the groups it's in is used again. Asking for it is a big question to WhatsApp. */
const GROUPS_MS = 60_000
/** How often it asks for something to do: right after something, while someone is signed in, and otherwise. Each time is a command on the free database. */
const PACE = { busy: 1200, open: 3000, idle: 20_000 }

const digest = text => createHash('sha256').update(text).digest()
/** What stands for a person on the page, instead of their id. */
const keyOf = id => digest(id).toString('base64url').slice(0, 16)
const sign = (secret, text) => createHmac('sha256', secret).update(text).digest('base64url')

/** What went wrong, in words for the page. */
class Refusal extends Error {}
const refuse = why => { throw new Refusal(why) }

/** The code in a group's link, or null. */
export const inviteOf = text => /(?:^|\/\/|\s)chat\.whatsapp\.com\/(?:invite\/)?([\w-]{16,32})(?=[/?#\s]|$)/i.exec(String(text ?? '').trim())?.[1] ?? null

/** Why WhatsApp didn't let the bot in. */
function whyNot(error) {
  const status = error?.output?.statusCode ?? error?.data, words = String(error?.message ?? '')
  if (status === 409 || /conflict/i.test(words)) return 'The bot is already in that group.'
  if (status === 419 || /resource-limit/i.test(words)) return 'That group is full.'
  if (status === 401 || status === 403 || /not-authorized|forbidden/i.test(words)) return "WhatsApp won't let the bot in. It may have been removed from that group before."
  if ([400, 404, 406, 410].includes(status) || /gone|not-acceptable|bad-request|item-not-found/i.test(words)) return "That link doesn't work anymore. Ask for a new one."
  return "WhatsApp didn't let the bot in. Try again later."
}

/** Sends JSON on one connection that stays open, because this happens thousands of times a day on a phone's data. */
export function createPost({ timeout = 10_000 } = {}) {
  const agents = { 'http:': new http.Agent({ keepAlive: true }), 'https:': new https.Agent({ keepAlive: true }) }
  return (url, token, body) => new Promise((resolve, reject) => {
    const target = new URL(url), text = Buffer.from(JSON.stringify(body))
    const request = (target.protocol === 'http:' ? http : https).request(target, {
      method: 'POST', agent: agents[target.protocol], timeout, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'content-length': text.length }
    }, response => {
      const parts = []
      response.on('data', part => parts.push(part)).on('error', reject).on('end', () => {
        if (response.statusCode !== 200) return reject(new Error(`The page said ${response.statusCode}`))
        try { resolve(JSON.parse(Buffer.concat(parts))) } catch (error) { reject(error) }
      })
    })
    request.on('timeout', () => request.destroy(new Error('The page took too long'))).on('error', reject).end(text)
  })
}

/**
 * The hidden page for the owner on the live site. The site can't reach a phone, so the bot fetches what was asked there and sends back the answers.
 * The site only passes things on: codes and sign-ins are made and checked here, and everything that's done goes through `whatsapp`.
 *
 * `whatsapp` is what it can do: `sendCode(text)` texts the owner and says whether that worked, `groups()` lists the groups it's in as { jid, name, people },
 * `members(jid)`, `inviteInfo(code)`, `join(code)`, `hello(jid, text)`, `findNumber(digits)`, `allIds(jid)`, `leaveBehind(jid)` and `forgetTalk(jid)`.
 */
export function createPortal({ url = '', token = '', inboxPath = '/api/inbox', line = LINES.portalCode, owner = false, load = () => null, state, nameOf = () => '', whatsapp, post = createPost(), now = Date.now, later = setTimeout, random = randomInt }) {
  const isOn = Boolean(url && token), inbox = isOn ? new URL(inboxPath, url).href : ''
  /** One per browser that asked, so nobody can make someone else's stop working. */
  const codes = new Map()
  /** The newest link from /mod, until it's used. */
  let way = null
  let sentCodes = [], joins = [], busyUntil = 0, listed = null
  const sessions = new Map()
  const sessionOf = sid => {
    const session = sessions.get(sid)
    if (session && (now() - session.usedAt > IDLE_MS || now() > session.until)) { sessions.delete(sid); return null }
    return session ?? null
  }

  async function groupsIn(isFresh = false) {
    if (isFresh || !listed || now() - listed.at > GROUPS_MS) listed = { at: now(), groups: await whatsapp.groups() }
    return listed.groups
  }
  const groupView = ({ jid, name, people = null }) => ({ jid, name, people, ...modesOf({ state }, jid) })
  const personView = ids => { const phone = ids.find(id => id.endsWith('@s.whatsapp.net')); return { key: keyOf(ids[0]), name: nameOf(ids), number: phone ? `+${phone.split('@')[0]}` : '' } }

  /** Turns it on in a group it's already in, and says hello there if that's wanted. */
  async function turnOn({ jid, name, people }, hello) {
    if (!state.isGroupOn(jid)) {
      state.addGroup(jid, name)
      if (hello) {
        const members = await whatsapp.members(jid).catch(() => [])
        await whatsapp.hello(jid, LINES.intro(state.languageOf(jid), !state.isOpen(jid) && !members.some(ids => state.isRegistered(ids))))
      }
    }
    return { group: groupView({ jid, name, people }) }
  }
  const registered = jid => state.groups().find(group => group.jid === jid) ?? refuse("The bot isn't on in that group anymore.")

  const actions = {
    async list() {
      // Without WhatsApp the registered ones are still there, only without how many people are in them.
      const inside = await groupsIn().catch(() => null), found = new Map((inside ?? []).map(group => [group.jid, group]))
      for (const { jid, name } of inside ?? []) state.renameGroup(jid, name)
      return {
        groups: state.coded().map(({ jid, name }) => ({ ...groupView({ jid, name, people: found.get(jid)?.people }), isGone: Boolean(inside) && !found.has(jid) })),
        others: (inside ?? []).filter(({ jid }) => !state.isGroupOn(jid)).map(({ jid, name, people }) => ({ jid, name, people })),
        people: state.users().map(personView),
        load: load()
      }
    },
    /** How loaded the bot is, which an open page asks for again and again. */
    load: () => ({ load: load() }),
    mode({ jid, name, value }) {
      const group = registered(jid)
      if (!changeMode({ state, forgetTalk: whatsapp.forgetTalk }, jid, name, value)) refuse("That setting doesn't exist.")
      return { group: groupView({ ...group, people: listed?.groups.find(each => each.jid === jid)?.people }) }
    },
    async on({ jid, hello }) {
      const group = (await groupsIn()).find(group => group.jid === jid) ?? refuse("The bot isn't in that group.")
      return turnOn(group, hello === true)
    },
    off({ jid }) {
      const { name } = registered(jid)
      state.removeGroup(jid)
      whatsapp.leaveBehind(jid)
      const inside = listed?.groups.find(group => group.jid === jid)
      return { other: inside ? { jid, name, people: inside.people } : null }
    },
    async join({ link, hello }) {
      const invite = inviteOf(link) ?? refuse("That's not a group link. It looks like https://chat.whatsapp.com/…")
      const info = await whatsapp.inviteInfo(invite).catch(error => refuse(whyNot(error)))
      const already = (await groupsIn()).find(group => group.jid === info.jid)
      if (already) return { ...await turnOn(already, hello === true), wasIn: true }
      joins = joins.filter(at => now() - at < 60 * 60_000)
      if (joins.length >= JOINS_AN_HOUR) refuse(`That's ${JOINS_AN_HOUR} groups in an hour. WhatsApp bans numbers that join too many, so wait a bit.`)
      joins.push(now())
      const jid = await whatsapp.join(invite).catch(error => refuse(whyNot(error)))
      const inside = (await groupsIn(true).catch(() => [])).find(group => group.jid === (jid || info.jid))
      // Some groups only let people in once an admin said yes.
      if (!inside) return { waiting: info.name }
      return turnOn(inside, hello === true)
    },
    async addPerson({ number }) {
      const digits = String(number ?? '').replace(/\D/g, '')
      if (digits.length < 8 || digits.length > 15) refuse('That number looks wrong. It needs the country code too, like 91 98765 43210.')
      const jid = await whatsapp.findNumber(digits) ?? refuse("That number isn't on WhatsApp. Check the country code.")
      const ids = userIds(jid, ...await whatsapp.allIds(jid)), had = state.isRegistered(ids)
      state.register(ids)
      return { person: personView(state.users().find(user => user.includes(ids[0]))), had }
    },
    removePerson({ key }) {
      const ids = state.users().find(user => keyOf(user[0]) === key) ?? refuse('They were already off the list.')
      state.unregister(ids)
      return { key }
    }
  }

  /** A new code for one browser. Its last one stops working. */
  async function sendCode(cid) {
    sentCodes = sentCodes.filter(at => now() - at < DAY_MS)
    if (now() - (sentCodes.at(-1) ?? -Infinity) < CODE_GAP_MS) refuse('A code was just sent. Wait half a minute before asking for another.')
    if (sentCodes.length >= CODES_A_DAY) refuse('Too many codes today. Send /mod to the bot for a link instead.')
    const digits = String(random(1_000_000)).padStart(6, '0')
    sentCodes.push(now())
    for (const [other, { until }] of codes) if (now() > until) codes.delete(other)
    codes.set(cid, { hash: digest(`${cid} ${digits}`), until: now() + CODE_MS, tries: 0 })
    if (!await whatsapp.sendCode(line(digits))) { codes.delete(cid); refuse("The bot couldn't send the code. WhatsApp may not be connected right now.") }
    return {}
  }
  function signIn(cid, digits) {
    const code = codes.get(cid)
    if (!code || now() > code.until) refuse('That code ran out. Ask for a new one.')
    if (!timingSafeEqual(digest(`${cid} ${digits}`), code.hash)) {
      if (++code.tries < MAX_TRIES) refuse('Wrong code. Check the newest message from the bot.')
      codes.delete(cid)
      refuse('Too many wrong codes. Ask for a new one.')
    }
    codes.delete(cid)
    return begin()
  }
  function useLink(lid) {
    if (!way || way.lid !== lid || now() > way.until) refuse('That link was used already or ran out. Send /mod to the bot for a new one.')
    way = null
    return begin()
  }
  function begin() {
    const sid = randomBytes(24).toString('base64url'), until = now() + SESSION_MS, ticket = `${sid}.${until}`
    sessions.set(sid, { until, usedAt: now() })
    // Signed, so the site can turn away anything made up without asking anyone.
    return { session: `${ticket}.${sign(token, `session ${ticket}`)}` }
  }

  /** Does one thing that was asked for, and returns the answer. */
  async function answer({ do: what, cid, lid, sid, code: digits, ...about }) {
    try {
      if (what === 'code') return { ok: true, ...await sendCode(String(cid)) }
      if (what === 'login') return { ok: true, ...signIn(String(cid), String(digits)) }
      // The owner's site portal only ever asks for codes and sign-ins.
      if (owner) refuse("The bot doesn't know that yet. Update it first.")
      if (what === 'link') return { ok: true, ...useLink(String(lid)) }
      const session = sessionOf(sid)
      if (!session) return { ok: false, signedOut: true, error: 'You were signed out. Ask for a new code.' }
      // A page that is only left open isn't someone doing something.
      if (what !== 'load') session.usedAt = now()
      if (what === 'logout') { sessions.delete(sid); return { ok: true } }
      if (!Object.hasOwn(actions, what)) refuse("The bot doesn't know that yet. Update it first.")
      return { ok: true, ...await actions[what](about) }
    } catch (error) {
      if (error instanceof Refusal) return { ok: false, error: error.message }
      console.error('Something on the mod page failed:', error.message)
      return { ok: false, error: "That didn't work. Try again." }
    }
  }

  let replies = []
  /** Hands over answers and does whatever is waiting. Returns whether there was anything. */
  async function tick() {
    const handing = replies
    const { asks = [] } = await post(inbox, token, { replies: handing })
    replies = replies.slice(handing.length)
    for (const ask of asks) replies = [...replies, { id: ask.id, reply: await answer(ask) }]
    if (asks.some(ask => ask.do !== 'load')) busyUntil = now() + 60_000
    return asks.length > 0
  }
  const pause = () => replies.length ? 0 : now() < busyUntil ? PACE.busy : [...sessions.keys()].some(sid => now() - (sessionOf(sid)?.usedAt ?? -Infinity) < 10 * 60_000) ? PACE.open : PACE.idle

  return {
    isOn, answer, tick, pause,
    /** A link that signs in whoever opens it, once. It's for the owner's chat only, and works however many codes strangers asked for. */
    link() {
      if (!isOn) return null
      const lid = randomBytes(24).toString('base64url'), until = now() + LINK_MS, ticket = `${lid}.${until}`
      way = { lid, until }
      // Behind a #, so it's never sent to the server with the page, and never in its logs.
      return `${new URL('/', url).href}#mod=${ticket}.${sign(token, `link ${ticket}`)}`
    },
    start() {
      if (!isOn) return
      let failed = 0
      const next = () => later(async () => {
        try { await tick(); failed = 0 } catch {
          // Without internet, or with the page down, answers wait a little and are then too old to matter.
          if (++failed > 3) replies = []
        }
        next()
      }, failed ? Math.min(60_000, PACE.idle * failed) : pause())?.unref?.()
      next()
    }
  }
}
