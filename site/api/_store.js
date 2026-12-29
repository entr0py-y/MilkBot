// Upstash Redis over its REST API, so the page needs no libraries.
const KEY = 'milkbot:live'
const url = () => process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL
const token = () => process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN

async function ask(path, body) {
  const response = await fetch(`${url()}${path}`, { method: 'POST', headers: { authorization: `Bearer ${token()}`, 'content-type': 'application/json' }, body: JSON.stringify(body) })
  if (!response.ok) throw new Error(`Redis said ${response.status}`)
  return response.json()
}
export const redis = async (...command) => (await ask('', command)).result
/** Several commands in one request. */
export const redisAll = async commands => (await ask('/pipeline', commands)).map(({ result, error }) => { if (error) throw new Error(error); return result })

export const save = value => redis('SET', KEY, JSON.stringify(value))

/** How long an answer is used again. Asking the page in ever new ways then still costs one lookup. */
const AGAIN_MS = 3000
let last = null
export function load(now = Date.now()) {
  if (last && now - last.at < AGAIN_MS) return last.value
  const value = redis('GET', KEY).then(raw => raw ? JSON.parse(raw) : null)
  // A failure is kept as well: a database that's down or out of requests isn't asked harder.
  value.catch(() => {})
  last = { at: now, value }
  return value
}
