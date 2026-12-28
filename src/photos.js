const MINUTE = 60_000
/** How far back a plain /pdf goes, and how far "/pdf30" can. */
const USUAL = 10
export const MAX_MINUTES = 60
export const MAX_PAGES = 20

/**
 * Which photos each person sent lately, for /pdf. Only a note of where to find them, in memory:
 * nothing is downloaded or saved until they ask for the PDF.
 */
export function createPhotos({ now = Date.now } = {}) {
  const sent = new Map()
  const waiting = new Map()
  const fresh = (key, minutes = MAX_MINUTES) => (sent.get(key) ?? []).filter(({ at }) => now() - at < minutes * MINUTE)

  return {
    add(chat, person, photo, id) {
      const key = `${chat} ${person}`
      if (sent.size > 200) for (const other of sent.keys()) if (!fresh(other).length) sent.delete(other)
      sent.set(key, [...fresh(key), { photo, id, at: now() }].slice(-MAX_PAGES))
    },
    /** Deleted for everyone, so it shouldn't come back in a PDF. */
    remove(chat, id) { for (const [key, list] of sent) if (key.startsWith(`${chat} `)) sent.set(key, list.filter(each => each.id !== id)) },
    /** The newest photo anyone sent in this chat within the hour, or null. */
    latest: chat => [...sent.keys()].filter(key => key.startsWith(`${chat} `)).flatMap(key => fresh(key)).sort((a, b) => b.at - a.at)[0]?.photo ?? null,
    /** What someone sent in the last minutes, oldest first. */
    of: (chat, person, minutes = USUAL) => fresh(`${chat} ${person}`, minutes).map(({ photo }) => photo),
    /** Forgets the ones that were used. Any that came in meanwhile stay. */
    used(chat, person, photos) {
      const key = `${chat} ${person}`
      sent.set(key, fresh(key).filter(({ photo }) => !photos.includes(photo)))
      waiting.delete(key)
    },
    /** While someone is collecting, their photos are for the PDF and get no answer of their own. */
    collect: (chat, person) => { waiting.set(`${chat} ${person}`, now()) },
    isCollecting: (chat, person) => now() - (waiting.get(`${chat} ${person}`) ?? -Infinity) < USUAL * MINUTE
  }
}
