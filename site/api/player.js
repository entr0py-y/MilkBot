import { load } from './_store.js'

/** One person's page, only by the code in their link. There is no way to ask who has one. */
export default async function handler(request, response) {
  const id = String(request.query?.id ?? '')
  response.setHeader('x-robots-tag', 'noindex')
  if (!/^[\w-]{12}$/.test(id)) return response.status(404).json({ error: 'no such page' })
  try {
    const { players = {}, receivedAt } = await load() ?? {}
    response.setHeader('cache-control', 'public, s-maxage=5')
    if (!Object.hasOwn(players, id)) return response.status(404).json({ error: 'no such page' })
    return response.status(200).json({ player: players[id], receivedAt })
  } catch {
    response.setHeader('cache-control', 'no-store')
    return response.status(503).json({ error: 'store unavailable' })
  }
}
