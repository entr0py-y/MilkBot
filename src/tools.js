import sharp from 'sharp'

const QR_READER = 'https://api.qrserver.com/v1/read-qr-code/'
const DEFAULT_MAX_SIDE = 1280
const MAX_TARGET_BYTES = 15_000_000
const MIN_SIDE = 200
/** More than this is too much for the memory of a phone. */
const MAX_PIXELS = 16_000_000

/** Human-readable file size, like "184 KB" or "1.4 MB". */
export const formatSize = bytes =>
  bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`

/**
 * Parses `/resize` arguments: empty (default 1280px), "200kb", "1.5mb", "800x600", or "1080".
 * Returns null when the input isn't a valid size.
 */
export function parseResize(raw = '') {
  const text = String(raw).trim().toLowerCase()
  if (!text) return { maxSide: DEFAULT_MAX_SIDE }
  const bytes = /^(\d+(?:\.\d+)?)\s*(kb|k|mb|m)$/.exec(text)
  if (bytes) {
    const scale = bytes[2].startsWith('m') ? 1024 * 1024 : 1024
    const targetBytes = Math.round(Number(bytes[1]) * scale)
    return targetBytes >= 1024 && targetBytes <= MAX_TARGET_BYTES ? { targetBytes } : null
  }
  const box = /^(\d{2,5})\s*[x×*]\s*(\d{2,5})$/.exec(text)
  if (box) {
    const [width, height] = [Number(box[1]), Number(box[2])]
    return width >= 16 && height >= 16 && width * height <= MAX_PIXELS ? { width, height } : null
  }
  const side = /^(\d{2,5})(?:\s*px)?$/.exec(text)
  if (side) {
    const maxSide = Number(side[1])
    return maxSide >= 16 && maxSide <= 4000 ? { maxSide } : null
  }
  return null
}

/**
 * Makes a photo smaller, or gives it an exact width and height, with white around it where the shape is different. With `targetBytes` it stays
 * as sharp as that allows. Always a JPEG, sent as a file so WhatsApp doesn't change it.
 */
export async function resizeImage(input, spec = { maxSide: DEFAULT_MAX_SIDE }, { quality = 82 } = {}) {
  const originalBytes = input.length
  const finish = ({ data, info }) => ({ data, width: info.width, height: info.height, bytes: data.length, originalBytes })
  const render = (size, q) => sharp(input).rotate().resize({ background: '#fff', ...size }).flatten({ background: '#fff' }).toColourspace('srgb')
    .jpeg({ quality: q, mozjpeg: true }).toBuffer({ resolveWithObject: true })
  const within = side => ({ width: side, height: side, fit: 'inside', withoutEnlargement: true })

  if (!spec.targetBytes) return finish(await render(spec.width ? { width: spec.width, height: spec.height, fit: 'contain' } : within(spec.maxSide), quality))

  const { width = DEFAULT_MAX_SIDE, height = DEFAULT_MAX_SIDE } = await sharp(input).metadata()
  let side = Math.min(4000, Math.max(width, height)), best = await render(within(side), 25)
  // At the lowest quality it has to fit. If it doesn't, the size it came out at tells how far down to go.
  while (best.data.length > spec.targetBytes && side > MIN_SIDE) {
    side = Math.max(MIN_SIDE, Math.floor(side * Math.min(0.9, Math.sqrt(spec.targetBytes / best.data.length) * 0.95)))
    best = await render(within(side), 25)
  }
  if (best.data.length > spec.targetBytes) return finish(best)
  for (let low = 26, high = 92; low <= high;) {
    const middle = Math.floor((low + high) / 2), tried = await render(within(side), middle)
    if (tried.data.length <= spec.targetBytes) { best = tried; low = middle + 1 } else high = middle - 1
  }
  return finish(best)
}

/** Decodes a QR code from an image using api.qrserver.com, which takes up to 1 MB. Returns the text or null if none is found. */
export async function readQrCode(input, { post = fetch } = {}) {
  const picture = await sharp(input).rotate().resize(1200, 1200, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#fff' }).jpeg({ quality: 88 }).toBuffer()
  const form = new FormData()
  form.append('file', new Blob([picture], { type: 'image/jpeg' }), 'qr.jpg')
  const response = await post(QR_READER, { method: 'POST', body: form, signal: AbortSignal.timeout(12_000) })
  if (!response.ok) throw new Error(`QR reader answered ${response.status}`)
  const payload = await response.json()
  const data = payload?.[0]?.symbol?.[0]?.data
  return typeof data === 'string' && data.trim() ? data.trim() : null
}
