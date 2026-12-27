import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import sharp from 'sharp'
import { fetchAnimeGif } from '../src/anime.js'
import { createBot } from '../src/bot.js'
import { createCoins } from '../src/coins.js'
import { readCommand } from '../src/commands.js'
import { createFlags } from '../src/flags.js'
import { createGemini } from '../src/gemini.js'
import { gifToMp4 } from '../src/media.js'
import { compressPdf, makePdf } from '../src/pdf.js'
import { playCommands, playFlag } from '../src/play.js'
import { qrPicture } from '../src/qr.js'
import { createSeen } from '../src/seen.js'
import { createState } from '../src/state.js'
import { createStones } from '../src/stones.js'
import { openStore } from '../src/store.js'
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

test('/ai on/off toggles freeform AI chat per group while keeping commands working', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'wa-ai-'))
  try {
    const file = path.join(dir, 'state.json')
    const state = createState(file)
    state.addGroup('g@g.us', 'Group')
    let aiCalls = 0
    const gemini = createGemini({ interactions: { create: async () => { aiCalls++; return { output_text: 'yo', steps: [] } } } })
    const sent = []
    const handle = createBot({ gemini, state })
    const run = async (prompt, over = {}) => {
      sent.length = 0
      await handle({
        chatId: 'g@g.us',
        chat: { isGroup: true, group: async () => ({ isAdmin: ids => ids.includes('admin@lid'), botIsAdmin: true }) },
        request: { prompt, command: readCommand(prompt), isOwner: false, sender: ['user@lid'], quotedText: '', attachments: [], ...over },
        send: async content => { sent.push(content) },
        download: async item => item.data
      })
      return sent[0]
    }
    assert.equal(state.isAiOn('g@g.us'), true)
    assert.equal((await run('hello')).text, 'yo')
    assert.equal(aiCalls, 1)
    assert.equal((await run('/ai off')).text, LINES.adminsOnly)
    assert.equal((await run('/ai off', { sender: ['admin@lid'] })).text, LINES.aiOff)
    assert.equal(createState(file).isAiOn('g@g.us'), false)
    assert.equal((await run('/ai')).text, LINES.aiStatus(false))
    assert.match((await run('/info')).text, /ai chat: \*off\*/)
    // Freeform chat is ignored, slash commands keep working.
    assert.equal(await run('hello again'), undefined)
    assert.equal(aiCalls, 1)
    assert.equal((await run('/ping')).text, LINES.ping)
    assert.equal((await run('/ai on', { sender: ['admin@lid'] })).text, LINES.aiOn)
    assert.equal((await run('back?')).text, 'yo')
    assert.equal(aiCalls, 2)
    // Removing the group resets the setting.
    state.setAi('g@g.us', false)
    state.removeGroup('g@g.us')
    assert.equal(state.isAiOn('g@g.us'), true)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('fetchAnimeGif and /kiss, /hug, /pat work in weeb mode with real gif->mp4 conversion', async () => {
  const fakeGif = await sharp({ create: { width: 16, height: 16, channels: 4, background: { r: 255, g: 120, b: 180, alpha: 1 } } }).gif().toBuffer()
  const mp4 = await gifToMp4(fakeGif)
  assert.ok(mp4.length > 100 && mp4.includes(Buffer.from('ftyp')))

  const fetched = await fetchAnimeGif('hug', {
    get: async url => url.includes('api.otakugifs.xyz')
      ? Response.json({ url: 'https://cdn.otakugifs.xyz/gifs/hug/sample.gif' })
      : new Response(fakeGif),
    convert: buf => buf
  })
  assert.ok(fetched.equals(fakeGif))
  // Falls back to the next provider when the first one fails (e.g. blocked on a phone network).
  const fallback = await fetchAnimeGif('pat', {
    get: async url => {
      if (url.includes('otakugifs') || url.includes('gifukai')) throw new TypeError('fetch failed')
      if (url.endsWith('/pat')) return Response.json({ results: [{ url: 'https://nekos.best/api/v2/pat/ok.gif' }] })
      return new Response(fakeGif)
    },
    convert: buf => buf
  })
  assert.ok(fallback.equals(fakeGif))
  await assert.rejects(fetchAnimeGif('kiss', {
    get: async () => Response.json({ url: 'https://evil.example/x.gif' }),
    sources: [{ name: 'bad', api: () => 'https://api.otakugifs.xyz/gif?reaction=kiss', pick: d => d?.url, hosts: ['cdn.otakugifs.xyz'] }]
  }), /host/)

  const sent = []
  const handle = createBot({ gemini: {}, state: { isOpen: () => true }, fetchReaction: async () => mp4 })
  const run = async (prompt, { weeb = true, targets = ['b@lid'] } = {}) => {
    sent.length = 0
    await handle({
      chatId: 'w@g.us', chat: { isGroup: true }, weeb,
      request: { prompt, command: readCommand(prompt), isOwner: false, sender: ['a@lid'], targets, quotedText: '', attachments: [] },
      send: async content => { sent.push(content) },
      download: async item => item.data
    })
    return sent[0]
  }
  assert.equal((await run('/kiss @b', { weeb: false })).text, LINES.weebNeeded)
  assert.equal((await run('/hug', { targets: [] })).text, LINES.animeWho('hug'))
  assert.equal((await run('/pat @a', { targets: ['a@lid'] })).text, LINES.animeSelf('pat'))
  const kiss = await run('/kiss @b')
  assert.deepEqual([kiss.gifPlayback, kiss.mimetype, kiss.caption, kiss.mentions], [true, 'video/mp4', '@a kissed @b', ['a@lid', 'b@lid']])
  assert.ok(kiss.video.equals(mp4))
  assert.equal((await run('/hug @b')).caption, '@a hugged @b')
  assert.equal((await run('/pat @b')).caption, '@a patted @b')
  assert.equal((await run('/punch @b')).caption, '@a punched @b')
  assert.equal((await run('/kick @b')).caption, '@a kicked @b')
  assert.equal((await run('/slap @b')).caption, '@a slapped @b')
  assert.equal((await run('/bonk @b')).caption, '@a bonked @b')
  assert.equal((await run('/cuddle @b')).caption, '@a cuddled @b')
  assert.equal((await run('/bite @b')).caption, '@a bit @b')
  assert.equal((await run('/cry', { targets: [] })).caption, '@a is crying')
  assert.equal((await run('/cry @b')).caption, '@a made @b cry')
  assert.equal((await run('/blush', { targets: [] })).caption, '@a is blushing')
  assert.equal((await run('/wave', { targets: [] })).caption, '@a waved at everyone')
  assert.equal((await run('/wave @b')).caption, '@a waved at @b')
  assert.equal((await run('/punch @a', { targets: ['a@lid'] })).text, LINES.animeSelf('punch'))
})

test('/tldr, /steal, /snipe, /welcome, and /profile work end-to-end', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'wa-extra-'))
  try {
    const state = createState(path.join(dir, 'state.json'))
    state.addGroup('g@g.us', 'Group')
    const seen = createSeen()
    seen.add('g@g.us', 'm1', { ids: ['b@lid'], text: 'secret message oops', at: Date.now() - 5000 })
    seen.remove('g@g.us', 'm1')
    const sticker = await sharp({ create: { width: 64, height: 64, channels: 4, background: { r: 20, g: 200, b: 120, alpha: 1 } } }).webp().toBuffer()
    const avatar = await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 250, g: 100, b: 100 } } }).png().toBuffer()
    const gemini = createGemini({ interactions: { create: async () => ({ output_text: '- point one\n- point two', steps: [] }) } })
    const sent = []
    const handle = createBot({
      gemini, state,
      activity: { nameOf: () => 'Zafkiel', ranking: () => [{ ids: ['b@lid'], count: 42 }] },
      coins: { balance: (_c, ids) => ids.includes('b@lid') ? 550 : 100 },
      cards: { collection: () => [{ n: 1 }, { n: 2 }, { n: 3 }] },
      stones: { of: () => [{ has: true }, { has: true }, { has: false }] },
      poke: { summary: () => ({ party: 3, caught: 12 }) }
    })
    const run = async (prompt, over = {}) => {
      sent.length = 0
      await handle({
        chatId: 'g@g.us',
        chat: {
          isGroup: true,
          lastDeleted: () => seen.lastDeleted('g@g.us'),
          photoOf: async () => avatar,
          group: async () => ({
            isAdmin: ids => ids.includes('admin@lid'),
            botIsAdmin: true,
            people: [['a@lid'], ['b@lid']]
          })
        },
        request: { prompt, command: readCommand(prompt), isOwner: false, sender: ['a@lid'], targets: [], quotedText: '', attachments: [], ...over },
        send: async content => { sent.push(content) },
        download: async item => item.data
      })
      return sent[0]
    }

    // /tldr
    assert.equal((await run('/tldr')).text, LINES.tldrHow)
    assert.equal((await run('/tldr', { quotedText: 'too short' })).text, LINES.tldrShort)
    assert.equal((await run('/summarize', { quotedText: 'x'.repeat(80) })).text, '- point one\n- point two')

    // /steal
    assert.equal((await run('/steal my pack | me')).text, LINES.stealHow)
    const stolen = await run('/steal Cool Pack | Eren', { attachments: [{ kind: 'sticker', mimetype: 'image/webp', bytes: sticker.length, data: sticker }] })
    assert.ok(stolen.sticker.includes(Buffer.from('Cool Pack')))
    assert.ok(stolen.sticker.includes(Buffer.from('Eren')))

    // /snipe
    const sniped = await run('/snipe')
    assert.match(sniped.text, /@b deleted .*:\nsecret message oops/)
    assert.deepEqual(sniped.mentions, ['b@lid'])
    assert.equal((await run('/snipe', { })).text.includes('secret message oops'), true)

    // /welcome
    assert.match((await run('/welcome')).text, /off/)
    assert.equal((await run('/welcome on')).text, LINES.adminsOnly)
    assert.equal((await run('/welcome yo {user}!', { sender: ['admin@lid'] })).text, LINES.welcomeSaved)
    assert.deepEqual(state.welcomeOf('g@g.us'), { on: true, text: 'yo {user}!' })
    assert.equal((await run('/welcome off', { sender: ['admin@lid'] })).text, LINES.welcomeOff)
    assert.equal(state.welcomeOf('g@g.us').on, false)
    state.removeGroup('g@g.us')
    assert.deepEqual(state.welcomeOf('g@g.us'), { on: false, text: '' })

    // /profile
    const prof = await run('/profile @b', { targets: ['b@lid'] })
    const meta = await sharp(prof.image).metadata()
    assert.deepEqual([meta.format, meta.width, meta.height], ['png', 800, 440])
    assert.equal(prof.caption, "@b's profile")
    assert.deepEqual(prof.mentions, ['b@lid'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('15-flag reaction race pays ranking-wise coins and /wins shows all-game leaderboard', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'wa-race-'))
  try {
    const coins = createCoins(path.join(dir, 'coins.json'))
    const stones = createStones({ store: openStore(path.join(dir, 'stones.json')) })
    const timers = []
    const sent = []
    let pickIdx = 0
    const flags = createFlags({
      pick: list => list[0],
      later: act => { timers.push(act); return {} }
    })
    const flushNext = async () => {
      const fn = timers.shift()
      if (fn) await fn()
    }
    const send = async content => { sent.push(content.text); return { key: { id: `m${sent.length}` } } }
    const cmd = playCommands({
      request: { sender: ['a@lid'], targets: [], isOwner: false }, args: '', chatId: 'g', send, say: text => send({ text }),
      chat: { isGroup: true, group: async () => ({ people: [['a@lid'], ['b@lid'], ['c@lid'], ['d@lid']] }) },
      activity: { nameOf: () => '' }, coins, flags, stones, mark: (...about) => stones.mark(...about)
    })

    await cmd.flag()
    assert.match(sent[0], /FLAG RACE — 15 flags/)
    // React to join (d joins then un-reacts to leave).
    assert.equal(flags.reacted('g', ['a@lid'], 'A', 'm1', '👍'), true)
    assert.equal(flags.reacted('g', ['b@lid'], 'B', 'm1', '❤️'), true)
    assert.equal(flags.reacted('g', ['c@lid'], 'C', 'm1', '🔥'), true)
    assert.equal(flags.reacted('g', ['d@lid'], 'D', 'm1', '👍'), true)
    assert.equal(flags.reacted('g', ['d@lid'], 'D', 'm1', ''), true)
    assert.equal(flags.reacted('g', ['z@lid'], 'Z', 'wrong-id', '👍'), false)

    // Lobby closes -> begins -> starts round 1.
    await flushNext()
    assert.match(sent.at(-1), /game on \(A, B, C\)/)
    await flushNext()
    assert.match(sent.at(-1), /^\*1\/15\*/)

    // Non-joined player can't score.
    assert.equal(playFlag({ flags, coins, chatId: 'g', sender: ['d@lid'], name: 'D', text: 'india', mark: stones.mark }), '')

    // Play all 15 rounds: A gets 8, B gets 4, C gets 3.
    const answers = ['india', 'pakistan', 'bangladesh', 'sri lanka', 'nepal', 'bhutan', 'maldives', 'afghanistan', 'china', 'japan', 'south korea', 'north korea', 'mongolia', 'vietnam', 'thailand']
    const order = [...Array(8).fill(['a@lid', 'A']), ...Array(4).fill(['b@lid', 'B']), ...Array(3).fill(['c@lid', 'C'])]
    for (let r = 0; r < 15; r++) {
      const [id, name] = order[r]
      const res = playFlag({ flags, coins, chatId: 'g', sender: [id], name, text: answers[r], mark: stones.mark })
      assert.match(res, new RegExp(`\\[${r + 1}/15\\]`))
      // Drain stale hint/timeout timers + trigger next round / finish.
      const pending = timers.splice(0)
      for (const fn of pending) await fn()
    }
    const finalMsg = sent.at(-1)
    assert.match(finalMsg, /FLAG RACE OVER/)
    assert.match(finalMsg, /🥇 A — \*8\* \(\+120/)
    assert.match(finalMsg, /🥈 B — \*4\* \(\+70/)
    assert.match(finalMsg, /🥉 C — \*3\* \(\+40/)
    assert.equal(coins.balance('g', ['a@lid']), 220)
    assert.equal(coins.balance('g', ['b@lid']), 170)
    assert.equal(coins.balance('g', ['c@lid']), 140)

    // Record other game wins and check /wins overall leaderboard.
    stones.mark('g', ['b@lid'], 'B', 'words')
    stones.mark('g', ['b@lid'], 'B', 'bombWins')
    stones.mark('g', ['a@lid'], 'A', 'actWins')
    sent.length = 0
    await cmd.wins()
    assert.match(sent[0], /ALL-GAME WINNERS/)
    assert.match(sent[0], /🥇 A — \*2\* wins/)
    assert.match(sent[0], /flag 1, act 1/)
    assert.match(sent[0], /🥈 B — \*2\* wins/)
    assert.match(sent[0], /hangman 1, bomb 1/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
