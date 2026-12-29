import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

/** What waits for the bot, and where its answers wait for the browser. Neither for longer than a minute. */
export const ASKS = 'milkbot:mod:asks', replyKey = id => `milkbot:mod:reply:${id}`, KEEP_S = 60

export const same = (given, wanted) => {
  const a = Buffer.from(String(given ?? '')), b = Buffer.from(String(wanted ?? ''))
  return a.length === b.length && timingSafeEqual(a, b)
}
export const isBot = request => {
  const secret = process.env.LIVE_TOKEN ?? ''
  return Boolean(secret) && same((request.headers.authorization ?? '').replace(/^Bearer\s+/i, ''), secret)
}

const mac = (kind, text) => createHmac('sha256', process.env.LIVE_TOKEN).update(`${kind} ${text}`).digest('base64url')
/** "name.until.signature". Signed, so anything made up is turned away without a look in the database. */
export const seal = (kind, ms) => { const text = `${randomBytes(18).toString('base64url')}.${Date.now() + ms}`; return `${text}.${mac(kind, text)}` }
/** The name in it, or null when it isn't ours or too old. The bot seals its sessions the same way. */
export function unseal(kind, sealed) {
  const [, text, name, until, signature] = /^(([\w-]{16,64})\.(\d{10,16}))\.([\w-]{43})$/.exec(typeof sealed === 'string' ? sealed : '') ?? []
  return text && same(signature, mac(kind, text)) && Date.now() < Number(until) ? name : null
}
/** Who asks, without keeping their address. */
export const visitor = request => mac('visitor', String(request.headers['x-real-ip'] ?? request.headers['x-forwarded-for'] ?? '').split(',')[0].trim()).slice(0, 16)
