/**
 * How fast one person may send commands. Too many replies in a row can also get the bot's number restricted.
 * Returns 'ok', then 'warn' once, then 'ignore' until they slow down.
 */
export function createLimit({ max = 5, windowMs = 30_000, now = Date.now } = {}) {
  const people = new Map()
  return key => {
    const person = people.get(key) ?? { times: [], warned: false }
    person.times = person.times.filter(time => now() - time < windowMs)
    // Forgetting quiet people keeps this small.
    if (people.size > 500) for (const [other, { times }] of people) if (now() - times.at(-1) > windowMs) people.delete(other)
    people.set(key, person)
    if (person.times.length < max) {
      person.times.push(now())
      person.warned = false
      return 'ok'
    }
    if (person.warned) return 'ignore'
    person.warned = true
    return 'warn'
  }
}
