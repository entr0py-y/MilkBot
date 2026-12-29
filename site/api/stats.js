import { load } from './_store.js'

/** The latest snapshot. The CDN keeps it a moment, so many visitors at once cost one lookup. */
export default async function handler(request, response) {
  try {
    const snapshot = await load()
    response.setHeader('cache-control', 'public, s-maxage=3')
    return response.status(200).json(snapshot ?? { empty: true })
  } catch (error) {
    response.setHeader('cache-control', 'no-store')
    return response.status(503).json({ error: 'store unavailable' })
  }
}
