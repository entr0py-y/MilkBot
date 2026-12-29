/** Counts in the server's own memory, so turning someone away costs nothing in the database. Every server counts for itself, which is enough to stop a flood. */
const seen = new Map()
const MOST = 5000

/** Whether `who` did this more than `max` times in `ms`. */
export function tooMany(who, max, ms, now = Date.now()) {
  const old = seen.get(who), entry = old && now < old.until ? old : { count: 0, until: now + ms }
  if (seen.size >= MOST) for (const [key, { until }] of seen) if (now >= until) seen.delete(key)
  // Still full of people who are all counting: the ones that came first go.
  if (seen.size >= MOST && !old) seen.delete(seen.keys().next().value)
  entry.count++
  seen.set(who, entry)
  return entry.count > max
}
/** For the tests. */
export const forgetAll = () => seen.clear()
