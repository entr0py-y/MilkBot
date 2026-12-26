import { createRequire } from 'node:module'
import sharp from 'sharp'

// Already here for linking the bot in a terminal, so QR codes need nothing new.
const require = createRequire(import.meta.url)
const QRCode = require('qrcode-terminal/vendor/QRCode')
const { M } = require('qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel')

/** Longer texts make squares too small for a phone to read off a screen. */
export const MAX_QR_BYTES = 800
const QUIET = 4

/** A QR code as a PNG. */
export async function qrPicture(text) {
  const bytes = Buffer.from(text, 'utf8')
  if (!bytes.length || bytes.length > MAX_QR_BYTES) throw new Error('Too long for a QR code')
  const code = new QRCode(-1, M)
  // The library writes one byte per character, so other alphabets have to be bytes already.
  code.addData(bytes.toString('latin1'))
  code.make()
  const count = code.getModuleCount(), size = count + QUIET * 2
  let squares = ''
  for (let row = 0; row < count; row++) for (let column = 0; column < count; column++) if (code.isDark(row, column)) squares += `M${column + QUIET} ${row + QUIET}h1v1h-1z`
  // Whole pixels per square keep the edges sharp.
  const pixels = size * Math.max(4, Math.ceil(800 / size))
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${pixels}" height="${pixels}" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${squares}"/></svg>`
  return sharp(Buffer.from(svg)).flatten({ background: '#fff' }).png().toBuffer()
}
