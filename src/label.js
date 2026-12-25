import { createHash } from 'node:crypto'
import { config } from './config.js'

const HAS_EXIF = 0x08
const HAS_XMP = 0x04
const HAS_ALPHA = 0x10

function chunk(type, data) {
  const head = Buffer.alloc(8)
  head.write(type, 'latin1')
  head.writeUInt32LE(data.length, 4)
  return Buffer.concat([head, data, Buffer.alloc(data.length % 2)])
}

function readChunks(webp) {
  if (webp.toString('latin1', 0, 4) !== 'RIFF' || webp.toString('latin1', 8, 12) !== 'WEBP') throw new Error('Not a WebP file.')
  const chunks = []
  for (let at = 12; at + 8 <= webp.length;) {
    const size = webp.readUInt32LE(at + 4)
    chunks.push({ type: webp.toString('latin1', at, at + 4), data: webp.subarray(at + 8, at + 8 + size) })
    at += 8 + size + size % 2
  }
  return chunks
}

/** The extended header that a WebP needs before it can carry metadata. */
function header(chunks) {
  const existing = chunks.find(({ type }) => type === 'VP8X')
  if (existing) return Buffer.from(existing.data)
  const lossless = chunks.find(({ type }) => type === 'VP8L')?.data
  const lossy = chunks.find(({ type }) => type === 'VP8 ')?.data
  if (!lossless && !lossy) throw new Error('Unknown kind of WebP file.')
  const bits = lossless?.readUInt32LE(1)
  const width = lossless ? (bits & 0x3fff) + 1 : lossy.readUInt16LE(6) & 0x3fff
  const height = lossless ? (bits >>> 14 & 0x3fff) + 1 : lossy.readUInt16LE(8) & 0x3fff
  const data = Buffer.alloc(10)
  data[0] = lossless && bits >>> 28 & 1 ? HAS_ALPHA : 0
  data.writeUIntLE(width - 1, 4, 3)
  data.writeUIntLE(height - 1, 7, 3)
  return data
}

/** Writes the name WhatsApp shows when someone taps the sticker: "pack • maker". The picture is untouched. */
export function labelSticker(webp, { pack, maker } = config.sticker) {
  const chunks = readChunks(webp)
  const info = Buffer.from(JSON.stringify({
    'sticker-pack-id': createHash('sha256').update(`${pack}\n${maker}`).digest('hex').slice(0, 32),
    'sticker-pack-name': pack,
    'sticker-pack-publisher': maker
  }))
  // A TIFF header with one entry, 0x5741, which is where WhatsApp keeps its JSON.
  const tiff = Buffer.from('49492a00080000000100415707000000000016000000', 'hex')
  tiff.writeUInt32LE(info.length, 14)

  const head = header(chunks)
  head[0] = (head[0] | HAS_EXIF) & ~HAS_XMP
  const body = Buffer.concat([
    chunk('VP8X', head),
    ...chunks.filter(({ type }) => !['VP8X', 'EXIF', 'XMP '].includes(type)).map(({ type, data }) => chunk(type, data)),
    chunk('EXIF', Buffer.concat([tiff, info]))
  ])
  const riff = Buffer.alloc(12)
  riff.write('RIFF', 0, 'latin1')
  riff.writeUInt32LE(body.length + 4, 4)
  riff.write('WEBP', 8, 'latin1')
  return Buffer.concat([riff, body])
}
