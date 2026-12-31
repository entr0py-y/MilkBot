import { createHmac } from 'node:crypto'
import { tooMany } from './_limit.js'
import { isBot, same } from './_mod.js'
import { redis, redisAll } from './_store.js'

/** What the computer has to say about a /vibecode, until the bot fetches it. */
const NEWS = 'milkbot:vibe:news', NEWS_S = 86_400
const KINDS = ['eta', 'say', 'ask', 'done', 'fail']
const isId = id => typeof id === 'string' && /^[\w-]{16,64}$/.test(id)
const isText = (text, most) => typeof text === 'string' && text.trim().length > 0 && text.length <= most
const isAgent = request => {
  const secret = process.env.VIBE_TOKEN ?? ''
  return Boolean(secret) && same((request.headers.authorization ?? '').replace(/^Bearer\s+/i, ''), secret)
}

/**
 * The way between /vibecode in WhatsApp and T3 Code on the owner's computer. The bot's secret can hand in a request and fetch news,
 * and the computer's own secret can only leave news. Requests are signed for T3 Code and never stored here.
 */
export default async function handler(request, response) {
  response.setHeader('cache-control', 'no-store')
  const say = (status, body) => response.status(status).json(body)
  if (request.method !== 'POST') return say(405, { error: 'POST only' })
  const fromBot = isBot(request), fromAgent = !fromBot && isAgent(request)
  if (!fromBot && !fromAgent) return say(401, { error: 'wrong secret' })
  const body = request.body && typeof request.body === 'object' ? request.body : {}

  if (fromAgent) {
    const { id, kind, text, sha = '' } = body
    if (!isId(id) || !KINDS.includes(kind) || !isText(text, 3000) || (sha && !/^[0-9a-f]{40}$/.test(sha))) return say(400, { error: 'not news' })
    try {
      await redisAll([['RPUSH', NEWS, JSON.stringify({ id, kind, text, sha })], ['LTRIM', NEWS, '-50', '-1'], ['EXPIRE', NEWS, String(NEWS_S)]])
      return say(200, { ok: true })
    } catch { return say(503, { error: 'store unavailable' }) }
  }

  if (body.do === 'news') {
    try { return say(200, { news: (await redis('LPOP', NEWS, '20') ?? []).map(raw => JSON.parse(raw)) }) } catch { return say(503, { error: 'store unavailable' }) }
  }
  if (body.do !== 'send' || !isId(body.id) || !isText(body.prompt, 4000)) return say(400, { error: 'not a request' })
  const { VIBE_HOOK_URL: hook, VIBE_HOOK_SECRET: secret } = process.env
  if (!hook || !secret) return say(503, { error: 'not set up' })
  if (tooMany('vibe', 20, 3_600_000)) return say(429, { error: 'too many' })
  const text = JSON.stringify({ id: body.id, prompt: body.prompt })
  try {
    const passed = await fetch(hook, { method: 'POST', headers: { 'content-type': 'application/json', 'x-vibe-signature': `sha256=${createHmac('sha256', secret).update(text).digest('hex')}` }, body: text, signal: AbortSignal.timeout(9000) })
    if (!passed.ok) { console.error('T3 Code said', passed.status); return say(502, { error: 'T3 Code said no' }) }
    return say(200, { ok: true })
  } catch { return say(502, { error: "can't reach T3 Code" }) }
}
