/** copify.sylk.monster moves text and files between devices with a short code. This sends to it, the way its own page does. */
const SITE = 'https://copify.sylk.monster'
const STORE = 'https://tuqllomrpqzwknmkptmk.supabase.co/storage/v1/object/upload/sign/transfers'
const TIMEOUT = 90_000
/** Copify takes files up to this size in one piece. */
export const MAX_COPY_BYTES = 50_000_000
const MAX_COPY_TEXT = 50_000
/** How long a code lasts. It works once, like on the website when nothing else is chosen. */
const MINUTES = 10
/** What Copify shows as photos and videos. Everything else travels as a file. */
const SHOWN = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/heic': 'heic', 'image/heif': 'heif',
  'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'video/3gpp': '3gp'
}
/** Names for files that arrive without one. */
const NAMES = { image: 'photo', video: 'video', sticker: 'sticker', audio: 'audio', document: 'file' }
const ENDINGS = { 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'application/pdf': 'pdf' }

/** A failure that says what a person can do about it. */
export class CopifyError extends Error {}

async function call(fetchImpl, url, options) {
  let response
  try {
    response = await fetchImpl(url, { ...options, signal: AbortSignal.timeout(TIMEOUT) })
  } catch (error) {
    console.error('Copify:', error.message)
    throw new CopifyError("copify isn't answering right now. try again in a bit")
  }
  if (response.ok) return response.json()
  console.error('Copify:', response.status)
  throw new CopifyError(response.status === 429 ? 'copify says that was too many at once. try again in a few minutes' : "copify isn't answering right now. try again in a bit")
}

/** `thing` is { text }, or { data, kind, mimetype, fileName }. Returns { code, link, minutes }. */
export async function copify(thing, { fetchImpl = fetch } = {}) {
  const create = body => call(fetchImpl, `${SITE}/api/transfers`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, expires_minutes: MINUTES })
  })
  const made = body => ({ code: body.code, link: `${SITE}/?c=${encodeURIComponent(body.code)}`, minutes: MINUTES })

  if (!thing.data) {
    if (thing.text.length > MAX_COPY_TEXT) throw new CopifyError('that text is too long for copify')
    return made(await create({ kind: 'text', content: thing.text }))
  }

  const { data, kind = 'document' } = thing
  if (data.length > MAX_COPY_BYTES) throw new CopifyError('that file is too big. copify takes up to 50 MB from here')
  const type = String(thing.mimetype ?? '').split(';')[0].trim().toLowerCase()
  const shown = Object.hasOwn(SHOWN, type) && kind !== 'document'
  const name = thing.fileName || [NAMES[kind] ?? 'file', SHOWN[type] ?? ENDINGS[type]].filter(Boolean).join('.')
  const transfer = await create({ kind: shown ? 'image' : 'file', items: [{ size_bytes: data.length, file_name: name, mime_type: shown ? type : 'application/octet-stream' }] })

  const [{ path, token }] = transfer.uploads
  await call(fetchImpl, `${STORE}/${path.split('/').map(encodeURIComponent).join('/')}?token=${encodeURIComponent(token)}`, {
    method: 'PUT', headers: { 'content-type': shown ? type : 'application/octet-stream', 'x-upsert': 'false' }, body: data
  })
  // The code only works once the site has checked that the file really arrived.
  await call(fetchImpl, `${SITE}/api/transfers/${transfer.code}/ready`, { method: 'POST', headers: { 'x-sender-token': transfer.sender_token } })
  return made(transfer)
}
