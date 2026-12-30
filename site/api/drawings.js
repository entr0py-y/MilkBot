import { drawKey, isBot } from './_mod.js'
import { redis } from './_store.js'

/** The bot collects what people have drawn. Only with the secret. */
export default async function handler(request, response) {
  response.setHeader('cache-control', 'no-store')
  if (request.method !== 'POST') return response.status(405).json({ error: 'POST only' })
  if (!isBot(request)) return response.status(401).json({ error: 'wrong secret' })
  const ids = (Array.isArray(request.body?.ids) ? request.body.ids : []).filter(id => /^[\w-]{24}$/.test(id)).slice(0, 20)
  if (!ids.length) return response.status(200).json({ drawings: {} })
  try {
    const found = await redis('MGET', ...ids.map(drawKey))
    return response.status(200).json({ drawings: Object.fromEntries(ids.flatMap((id, at) => found[at] ? [[id, JSON.parse(found[at])]] : [])) })
  } catch {
    return response.status(503).json({ error: 'store unavailable' })
  }
}
