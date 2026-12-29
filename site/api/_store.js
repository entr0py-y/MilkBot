// One key in Upstash Redis, over its REST API, so the page needs no libraries.
const KEY = 'milkbot:live'
const url = () => process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL
const token = () => process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN

async function redis(command) {
  const response = await fetch(url(), { method: 'POST', headers: { authorization: `Bearer ${token()}`, 'content-type': 'application/json' }, body: JSON.stringify(command) })
  if (!response.ok) throw new Error(`Redis said ${response.status}`)
  return (await response.json()).result
}

export const save = value => redis(['SET', KEY, JSON.stringify(value)])
export const load = async () => { const raw = await redis(['GET', KEY]); return raw ? JSON.parse(raw) : null }
