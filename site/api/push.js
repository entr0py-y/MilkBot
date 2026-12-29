import { isBot } from './_mod.js'
import { save } from './_store.js'

const MAX_BYTES = 900_000

/** The bot sends its snapshot here. Only with the secret, and only a reasonable size. */
export default async function handler(request, response) {
  if (request.method !== 'POST') return response.status(405).json({ error: 'POST only' })
  if (!isBot(request)) return response.status(401).json({ error: 'wrong secret' })
  const body = typeof request.body === 'string' ? JSON.parse(request.body) : request.body
  if (!body || typeof body !== 'object' || Array.isArray(body)) return response.status(400).json({ error: 'not a snapshot' })
  if (JSON.stringify(body).length > MAX_BYTES) return response.status(413).json({ error: 'too big' })
  // The server's clock decides how old it is, not the phone's.
  await save({ ...body, receivedAt: Date.now() })
  return response.status(204).end()
}
