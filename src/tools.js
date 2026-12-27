import sharp from 'sharp'

const QR_READER = 'https://api.qrserver.com/v1/read-qr-code/'
const DEFAULT_MAX_SIDE = 1280
const MAX_TARGET_BYTES = 15_000_000
const MIN_SIDE = 200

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
    return width >= 16 && height >= 16 && width <= 8000 && height <= 8000 ? { width, height } : null
  }
  const side = /^(\d{2,5})(?:\s*px)?$/.exec(text)
  if (side) {
    const maxSide = Number(side[1])
    return maxSide >= 16 && maxSide <= 8000 ? { maxSide } : null
  }
  return null
}

/**
 * Resizes an image to fit dimensions or a target byte budget. Always outputs JPEG so WhatsApp
 * documents keep the exact pixel size and KB.
 */
export async function resizeImage(input, spec = { maxSide: DEFAULT_MAX_SIDE }, { quality = 82 } = {}) {
  const originalBytes = input.length
  const meta = await sharp(input).rotate().metadata()
  const baseWidth = meta.width ?? DEFAULT_MAX_SIDE
  const baseHeight = meta.height ?? DEFAULT_MAX_SIDE

  const render = async (maxW, maxH, q) =>
    sharp(input).rotate().resize(maxW, maxH, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#fff' }).toColourspace('srgb').jpeg({ quality: q, mozjpeg: true })
      .toBuffer({ resolveWithObject: true })

  if (!spec.targetBytes) {
    const maxW = spec.width ?? spec.maxSide ?? DEFAULT_MAX_SIDE
    const maxH = spec.height ?? spec.maxSide ?? DEFAULT_MAX_SIDE
    const { data, info } = await render(maxW, maxH, quality)
    return { data, width: info.width, height: info.height, bytes: data.length, originalBytes }
  }

  let side = Math.max(baseWidth, baseHeight)
  let best = null
  for (let step = 0; step < 10; step++) {
    let low = 25, high = 92, fit = null
    // Binary search quality first so dimensions stay as sharp as possible.
    while (low <= high) {
      const mid = Math.floor((low + high) / 2)
      const out = await render(side, side, mid)
      best = out
      if (out.data.length <= spec.targetBytes) { fit = out; low = mid + 1 }
      else high = mid - 1
    }
    if (fit) return { data: fit.data, width: fit.info.width, height: fit.info.height, bytes: fit.data.length, originalBytes }
    if (side <= MIN_SIDE) break
    side = Math.max(MIN_SIDE, Math.round(side * 0.8))
  }
  return { data: best.data, width: best.info.width, height: best.info.height, bytes: best.data.length, originalBytes }
}

/** Decodes a QR code from an image using api.qrserver.com. Returns the text or null if none is found. */
export async function readQrCode(input, { post = fetch } = {}) {
  const png = await sharp(input).rotate().resize(1200, 1200, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#fff' }).png().toBuffer()
  const form = new FormData()
  form.append('file', new Blob([png], { type: 'image/png' }), 'qr.png')
  const response = await post(QR_READER, { method: 'POST', body: form, signal: AbortSignal.timeout(12_000) })
  if (!response.ok) throw new Error(`QR reader answered ${response.status}`)
  const payload = await response.json()
  const data = payload?.[0]?.symbol?.[0]?.data
  return typeof data === 'string' && data.trim() ? data.trim() : null
}
