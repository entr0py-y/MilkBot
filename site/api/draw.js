import { tooMany } from './_limit.js'
import { DRAW_S, drawKey, readLink, visitor } from './_mod.js'
import { redis } from './_store.js'

const MOST_STROKES = 2000, MOST_NUMBERS = 60_000, LATE_MS = 10_000
const isNumber = n => Number.isInteger(n) && n >= -100 && n <= 1100
const isStroke = stroke => stroke && Number.isInteger(stroke.c) && stroke.c >= 0 && stroke.c < 12 && Number.isInteger(stroke.w) && stroke.w >= 0 && stroke.w < 4 &&
  Array.isArray(stroke.p) && stroke.p.length >= 2 && stroke.p.length % 2 === 0 && stroke.p.every(isNumber)

/** The drawing page hands in what someone has drawn so far. Only with a link from the bot, only until its time is over, and only lines, never a picture. */
export default async function handler(request, response) {
  response.setHeader('cache-control', 'no-store')
  const say = (status, body) => response.status(status).json(body)
  if (request.method !== 'POST') return say(405, { error: 'POST only' })
  if (!/^application\/json\b/i.test(request.headers['content-type'] ?? '')) return say(415, { error: 'JSON only' })
  if (tooMany(`draw ${visitor(request)}`, 120, 60_000)) return say(429, { error: 'too many' })
  const { link, strokes, pick, done } = request.body ?? {}, about = process.env.LIVE_TOKEN ? readLink(link) : null
  if (!about) return say(400, { error: 'bad link' })
  const now = Date.now()
  if (now > about.u + LATE_MS) return say(410, { error: 'over', now })
  // Only asking what time it is here.
  if (strokes === undefined) return say(200, { now })
  if (!Array.isArray(strokes) || strokes.length > MOST_STROKES || !strokes.every(isStroke) || strokes.reduce((sum, { p }) => sum + p.length, 0) > MOST_NUMBERS || !Number.isInteger(pick) || !about.w[pick]) return say(400, { error: 'bad drawing' })
  if (tooMany(`draw ${about.i}`, 40, 5 * 60_000)) return say(429, { error: 'too many' })
  try {
    await redis('SET', drawKey(about.i), JSON.stringify({ strokes: strokes.map(({ c, w, p }) => ({ c, w, p })), pick, done: done === true }), 'EX', String(DRAW_S))
    return say(200, { now })
  } catch {
    return say(503, { error: 'store unavailable' })
  }
}
