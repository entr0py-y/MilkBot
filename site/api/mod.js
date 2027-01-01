import { tooMany } from './_limit.js'
import { ASKS, KEEP_S, replyKey, seal, unseal, visitor } from './_mod.js'
import { redis, redisAll } from './_store.js'

const HOUR_S = 3600, CODES_AN_HOUR = 3, CODES_A_DAY = 6
const MINUTE = 60_000
const USE_MOD = 'Send /mod to the bot for a link instead.'
/** What a signed-in browser may ask for, and what goes along. Everything else is left out. */
const ASKABLE = { list: [], load: [], mode: ['jid', 'name', 'value'], on: ['jid', 'hello'], off: ['jid'], join: ['link', 'hello'], addPerson: ['number'], removePerson: ['key'], logout: [] }
const isShort = value => typeof value === 'boolean' || (typeof value === 'string' && value.length <= 300)

/** Hands something to the bot, and returns what to ask the answer with. */
async function hand(ask) {
  const id = seal('reply', 2 * KEEP_S * 1000)
  await redisAll([['RPUSH', ASKS, JSON.stringify({ ...ask, id: unseal('reply', id), at: Date.now() })], ['LTRIM', ASKS, '-50', '-1'], ['EXPIRE', ASKS, String(KEEP_S)]])
  return id
}

/**
 * The browser's side of the hidden page. It only passes things on to the bot, which makes and checks codes and sign-ins itself.
 * Everyone can ask for a code, but it only ever goes to the owner's WhatsApp.
 */
export default async function handler(request, response) {
  response.setHeader('cache-control', 'no-store')
  const say = (status, body) => response.status(status).json(body)
  if (request.method !== 'POST') return say(405, { error: 'POST only' })
  // A form on another site can't send this type, so nobody can make a visitor's browser ask for codes.
  if (!/^application\/json\b/i.test(request.headers['content-type'] ?? '')) return say(415, { error: 'JSON only' })
  const body = request.body
  if (!process.env.LIVE_TOKEN || !body || typeof body !== 'object' || Array.isArray(body)) return say(400, { error: "That didn't work. Try again." })
  const who = visitor(request)
  // Before the database hears of it. The page itself asks once a second while it waits.
  if (tooMany(`any ${who}`, 150, MINUTE)) return say(429, { error: 'That was a lot at once. Wait a minute.' })
  try {
    if (body.do === 'reply') {
      const id = unseal('reply', body.id)
      if (!id) return say(400, { error: "That didn't work. Try again." })
      // One answer is only waited for by one browser, for a minute.
      if (tooMany(`reply ${id}`, 100, 3 * MINUTE)) return say(429, { error: "That didn't work. Try again." })
      const raw = await redis('GETDEL', replyKey(id))
      return say(200, raw ? { reply: JSON.parse(raw) } : { waiting: true })
    }
    if (body.do === 'code') {
      const many = { error: `Too many codes. ${USE_MOD}` }
      if (tooMany(`codes ${who}`, CODES_AN_HOUR, 60 * MINUTE) || tooMany('codes', 3 * CODES_A_DAY, 60 * MINUTE)) return say(429, many)
      const mine = `milkbot:mod:codes:${who}`, all = 'milkbot:mod:codes'
      const [count] = await redisAll([['INCR', mine], ['EXPIRE', mine, String(HOUR_S), 'NX']])
      if (count > CODES_AN_HOUR) return say(429, many)
      const [total] = await redisAll([['INCR', all], ['EXPIRE', all, String(24 * HOUR_S), 'NX']])
      if (total > CODES_A_DAY) return say(429, many)
      const ticket = seal('ticket', 10 * 60_000)
      return say(200, { id: await hand({ do: 'code', cid: unseal('ticket', ticket) }), ticket })
    }
    if (body.do === 'login') {
      const cid = unseal('ticket', body.ticket)
      if (!cid) return say(401, { error: 'That code ran out. Ask for a new one.' })
      if (!/^\d{6}$/.test(body.code)) return say(400, { error: 'The code has 6 digits.' })
      return say(200, { id: await hand({ do: 'login', cid, code: body.code }) })
    }
    if (body.do === 'link') {
      const lid = unseal('link', body.link)
      if (!lid) return say(401, { error: 'That link was used already or ran out. Send /mod to the bot for a new one.' })
      return say(200, { id: await hand({ do: 'link', lid }) })
    }
    const sid = unseal('session', body.session)
    if (!sid) return say(401, { signedOut: true, error: 'You were signed out. Ask for a new code.' })
    if (!Object.hasOwn(ASKABLE, body.do)) return say(400, { error: "That didn't work. Try again." })
    const about = Object.fromEntries(ASKABLE[body.do].filter(key => isShort(body[key])).map(key => [key, body[key]]))
    return say(200, { id: await hand({ ...about, do: body.do, sid }) })
  } catch {
    return say(503, { error: "Can't reach the page server. Try again." })
  }
}
