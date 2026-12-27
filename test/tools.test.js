import assert from 'node:assert/strict'
import { test } from 'node:test'
import sharp from 'sharp'
import { createBot } from '../src/bot.js'
import { readCommand } from '../src/commands.js'
import { createGemini } from '../src/gemini.js'
import { compressPdf, makePdf } from '../src/pdf.js'
import { qrPicture } from '../src/qr.js'
import { formatSize, parseResize, readQrCode, resizeImage } from '../src/tools.js'
import { LINES } from '../src/voice.js'

const makeNoiseImage = async (width = 1600, height = 1200) => {
  const raw = Buffer.alloc(width * height * 3)
  for (let i = 0; i < raw.length; i++) raw[i] = (i * 17 + (i >> 5) * 31) % 256
  return sharp(raw, { raw: { width, height, channels: 3 } }).jpeg({ quality: 95 }).toBuffer()
}

const makeWav = (seconds = 0.4, rate = 16000) => {
  const samples = Math.floor(seconds * rate)
  const buf = Buffer.alloc(44 + samples * 2)
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + samples * 2, 4); buf.write('WAVE', 8)
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34)
  buf.write('data', 36); buf.writeUInt32LE(samples * 2, 40)
  for (let i = 0; i < samples; i++) buf.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 440 * i / rate) * 12000), 44 + i * 2)
  return buf
}

test('parseResize and formatSize handle common image size formats', () => {
  assert.deepEqual(parseResize(''), { maxSide: 1280 })
  assert.deepEqual(parseResize('200kb'), { targetBytes: 200 * 1024 })
  assert.deepEqual(parseResize('1.5 MB'), { targetBytes: Math.round(1.5 * 1024 * 1024) })
  assert.deepEqual(parseResize('800x600'), { width: 800, height: 600 })
  assert.deepEqual(parseResize('1080'), { maxSide: 1080 })
  assert.deepEqual(parseResize('1080px'), { maxSide: 1080 })
  assert.deepEqual(parseResize('10kb'), { targetBytes: 10 * 1024 })
  assert.equal(parseResize('abc'), null)
  assert.equal(parseResize('500b'), null)
  assert.equal(parseResize('99999'), null)
  assert.equal(formatSize(512), '512 B')
  assert.equal(formatSize(2048), '2 KB')
  assert.equal(formatSize(2.5 * 1024 * 1024), '2.5 MB')
})

test('resizeImage fits dimensions and target byte limits', async () => {
  const big = await makeNoiseImage(1600, 1200)
  const boxed = await resizeImage(big, { width: 640, height: 640 })
  assert.ok(boxed.width <= 640 && boxed.height <= 640)
  const meta = await sharp(boxed.data).metadata()
  assert.equal(meta.format, 'jpeg')
  assert.equal(meta.width, boxed.width)

  const tiny = await resizeImage(big, { targetBytes: 50 * 1024 })
  assert.ok(tiny.bytes <= 50 * 1024, `expected <= 50KB, got ${tiny.bytes}`)
})

test('compressPdf shrinks a photo PDF with a valid xref and refuses locked PDFs', async () => {
  const photo = await makeNoiseImage(1600, 1200)
  const pdf = await makePdf([() => photo, () => photo], 'notes')
  const compressed = await compressPdf(pdf)
  assert.ok(compressed.data && compressed.bytes < compressed.originalBytes, 'should shrink PDF')
  const text = compressed.data.toString('latin1')
  assert.match(text, /^%PDF-1\.4[\s\S]*%%EOF\n$/)
  const offsets = [...text.slice(text.lastIndexOf('xref\n0')).matchAll(/^(\d{10}) 00000 n/gm)].map(([, at]) => Number(at))
  assert.ok(offsets.length >= 6 && offsets.every((at, index) => text.startsWith(`${index + 1} 0 obj`, at)))

  const locked = Buffer.concat([pdf, Buffer.from('\n/Encrypt 99 0 R')])
  assert.deepEqual(await compressPdf(locked), { reason: 'locked' })
  assert.deepEqual(await compressPdf(Buffer.from('not a pdf')), { reason: 'locked' })
})

test('readQrCode decodes API output and returns null when no QR is found', async () => {
  const png = await qrPicture('https://example.com/test')
  const decoded = await readQrCode(png, {
    post: async () => Response.json([{ type: 'qrcode', symbol: [{ seq: 0, data: 'https://example.com/test', error: null }] }])
  })
  assert.equal(decoded, 'https://example.com/test')
  const empty = await readQrCode(png, {
    post: async () => Response.json([{ type: 'qrcode', symbol: [{ seq: 0, data: null, error: 'could not find/read QR Code' }] }])
  })
  assert.equal(empty, null)
})

test('/compress, /resize, /ocr, /readqr, /transcribe commands work end-to-end', async () => {
  const photo = await makeNoiseImage(1200, 900)
  const pdf = await makePdf([() => photo], 'lecture')
  const wav = makeWav(0.3)
  let reply = 'Hello from image'
  const gemini = createGemini({ interactions: { create: async () => ({ output_text: reply, steps: [] }) } })
  const sent = []
  const handle = createBot({
    gemini,
    state: { isOpen: () => true },
    readQr: async () => 'https://example.com/qr'
  })
  const run = async (prompt, attachments = []) => {
    sent.length = 0
    await handle({
      chatId: 't', chat: { isGroup: true },
      request: { prompt, command: readCommand(prompt), isOwner: true, sender: ['a@lid'], quotedText: '', attachments },
      send: async content => { sent.push(content) },
      download: async item => item.data
    })
    return sent[0]
  }
  const imgAtt = { kind: 'image', mimetype: 'image/jpeg', bytes: photo.length, data: photo }
  const pdfAtt = { kind: 'document', mimetype: 'application/pdf', fileName: 'lecture.pdf', bytes: pdf.length, data: pdf }
  const audAtt = { kind: 'audio', mimetype: 'audio/wav', bytes: wav.length, data: wav }

  // /compress
  assert.equal((await run('/compress')).text, LINES.compressHow)
  const cPdf = await run('/compress', [pdfAtt])
  assert.equal(cPdf.mimetype, 'application/pdf')
  assert.ok(cPdf.document.length < pdf.length)
  const cImg = await run('/compress', [imgAtt])
  assert.equal(cImg.mimetype, 'image/jpeg')
  assert.ok(cImg.document.length < photo.length)

  // /resize
  assert.equal((await run('/resize 200kb')).text, LINES.resizeHow)
  assert.equal((await run('/resize nope', [imgAtt])).text, LINES.resizeBad)
  const resized = await run('/resize 60kb', [imgAtt])
  assert.equal(resized.fileName, 'resized.jpg')
  assert.ok(resized.document.length <= 60 * 1024)

  // /ocr
  assert.equal((await run('/ocr')).text, LINES.ocrHow)
  assert.equal((await run('/ocr', [imgAtt])).text, 'Hello from image')
  reply = 'NO_TEXT'
  assert.equal((await run('/ocr', [imgAtt])).text, LINES.ocrEmpty)

  // /readqr
  assert.equal((await run('/readqr')).text, LINES.readQrHow)
  assert.equal((await run('/readqr', [imgAtt])).text, 'https://example.com/qr')

  // /transcribe
  assert.equal((await run('/transcribe')).text, LINES.transcribeHow)
  reply = 'kal milte hain'
  assert.equal((await run('/transcribe', [audAtt])).text, 'kal milte hain')
  reply = 'NO_SPEECH'
  assert.equal((await run('/transcribe', [audAtt])).text, LINES.transcribeEmpty)

  // backUpdated formatting
  assert.equal(LINES.backUpdated(['Added /rename', 'Added /ocr']), "ok im back. you may continue\n\n*what's new:*\n- Added /rename\n- Added /ocr")
})
