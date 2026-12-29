import { load } from './_store.js'

/** The latest snapshot. The CDN keeps it a moment, so many visitors at once cost one lookup. */
export default async function handler(request, response) {
  // Asked in ever new ways, the CDN would have to pass every one of them on.
  if (Object.keys(request.query ?? {}).length) return response.status(404).json({ error: 'no such page' })
  try {
    const snapshot = await load()
    response.setHeader('cache-control', 'public, s-maxage=3')
    // People's own pages are only for whoever has their link, so they never go out here.
    const { players, ...open } = snapshot ?? { empty: true }
    return response.status(200).json(open)
  } catch (error) {
    response.setHeader('cache-control', 'no-store')
    return response.status(503).json({ error: 'store unavailable' })
  }
}
