import { ASKS, isBot, KEEP_S, replyKey } from './_mod.js'
import { redisAll } from './_store.js'

/** The bot hands in its answers here and takes what's waiting for it. Only with the secret. */
export default async function handler(request, response) {
  response.setHeader('cache-control', 'no-store')
  if (request.method !== 'POST') return response.status(405).json({ error: 'POST only' })
  if (!isBot(request)) return response.status(401).json({ error: 'wrong secret' })
  const replies = (Array.isArray(request.body?.replies) ? request.body.replies : []).filter(({ id } = {}) => /^[\w-]{16,64}$/.test(id)).slice(0, 50)
  try {
    const results = await redisAll([...replies.map(({ id, reply }) => ['SET', replyKey(id), JSON.stringify(reply), 'EX', String(KEEP_S)]), ['LPOP', ASKS, '20']])
    // What nobody waits for anymore isn't done late.
    const asks = (results.at(-1) ?? []).map(raw => JSON.parse(raw)).filter(({ at }) => Date.now() - at < KEEP_S * 1000)
    return response.status(200).json({ asks })
  } catch {
    return response.status(503).json({ error: 'store unavailable' })
  }
}
