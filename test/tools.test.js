import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { proto } from 'baileys'
import sharp from 'sharp'
import { fetchAnimeGif } from '../src/anime.js'
import { createBot } from '../src/bot.js'
import { createCoins } from '../src/coins.js'
import { readCommand, readNumber } from '../src/commands.js'
import { createFlags } from '../src/flags.js'
import { createGemini } from '../src/gemini.js'
import { gifToMp4 } from '../src/media.js'
import { compressPdf, makePdf } from '../src/pdf.js'
import { createRaces } from '../src/race.js'
import { playCommands, playFlag, playPokeGuess } from '../src/play.js'
import { createPokeGuess, makeReveal, makeSilhouette } from '../src/pokeguess.js'
import { hasMedia } from '../src/nvidia.js'
import { qrPicture } from '../src/qr.js'
import { createSeen } from '../src/seen.js'
import { createState } from '../src/state.js'
import { createStones } from '../src/stones.js'
import { openStore } from '../src/store.js'
import { formatSize, parseResize, readQrCode, resizeImage } from '../src/tools.js'
import { evaluate, readMessage } from '../src/trigger.js'
import { help, isHelpTopic, LINES } from '../src/voice.js'
import { createWelcome, joinedIn } from '../src/welcome.js'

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
  assert.equal((await run('/kiss @b', { weeb: false })).text, LINES.weebNeeded(false))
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
    seen.remove('g@g.us', 'm1', ['b@lid', '9100000@s.whatsapp.net'])
    // What an admin or the bot took down stays down.
    seen.add('g@g.us', 'm2', { ids: ['b@lid'], text: 'something nasty', at: Date.now() - 4000 })
    seen.remove('g@g.us', 'm2', ['admin@lid'])
    const sticker = await sharp({ create: { width: 64, height: 64, channels: 4, background: { r: 20, g: 200, b: 120, alpha: 1 } } }).webp().toBuffer()
    const avatar = await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 250, g: 100, b: 100 } } }).png().toBuffer()
    const gemini = createGemini({ interactions: { create: async () => ({ output_text: '- point one\n- point two', steps: [] }) } })
    const sent = []
    const handle = createBot({
      gemini, state,
      activity: { nameOf: () => 'Zafkiel', ranking: () => [{ ids: ['b@lid'], count: 42 }] },
      coins: { balance: (_c, ids) => ids.includes('b@lid') ? 550 : 100 },
      cards: { collection: () => [{ n: 1 }, { n: 2 }, { n: 3 }], isUnnamed: () => false, isSpoiled: () => false },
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
    assert.match(sent[0], /FLAG RACE, 15 flags/)
    // React to join (d joins then un-reacts to leave).
    assert.equal(flags.race.reacted('g', ['a@lid'], 'A', 'm1', '👍'), true)
    assert.equal(flags.race.reacted('g', ['b@lid'], 'B', 'm1', '❤️'), true)
    assert.equal(flags.race.reacted('g', ['c@lid'], 'C', 'm1', '🔥'), true)
    assert.equal(flags.race.reacted('g', ['d@lid'], 'D', 'm1', '👍'), true)
    assert.equal(flags.race.reacted('g', ['d@lid'], 'D', 'm1', ''), true)
    assert.equal(flags.race.reacted('g', ['z@lid'], 'Z', 'wrong-id', '👍'), false)

    // Lobby closes -> begins -> starts round 1.
    await flushNext()
    assert.match(sent.at(-1), /^A, B, C\. 15 flags/)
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
    assert.match(finalMsg, /🥇 A: \*8\* \(\+120/)
    assert.match(finalMsg, /🥈 B: \*4\* \(\+70/)
    assert.match(finalMsg, /🥉 C: \*3\* \(\+40/)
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

test('only one game runs at a time, /cancel stops it, and /pokeguess silhouette race pays ranking-wise', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'wa-pg-'))
  try {
    const coins = createCoins(path.join(dir, 'coins.json'))
    const stones = createStones({ store: openStore(path.join(dir, 'stones.json')) })
    const art = await sharp({ create: { width: 80, height: 80, channels: 4, background: { r: 240, g: 200, b: 0, alpha: 1 } } }).png().toBuffer()
    const shadow = await makeSilhouette(art)
    const color = await makeReveal(art)
    assert.deepEqual(await sharp(shadow).metadata().then(m => [m.width, m.height, m.format]), [420, 420, 'png'])
    assert.deepEqual(await sharp(color).metadata().then(m => [m.width, m.height, m.format]), [420, 420, 'png'])

    const timers = []
    const sent = []
    const flags = createFlags({ later: () => ({}) })
    const pokeGuess = createPokeGuess({
      pick: list => list[0],
      later: act => { timers.push(act); return {} },
      fetchArt: async () => art,
      silhouette: async () => shadow,
      reveal: async () => color
    })
    const send = async content => { sent.push(content); return { key: { id: `m${sent.length}` } } }
    const makeCmd = (sender = ['a@lid'], isOwner = false, isAdmin = false, args = '') => playCommands({
      request: { sender, targets: [], isOwner }, args, chatId: 'g', send, say: text => send({ text }),
      chat: { isGroup: true, group: async () => ({ people: [['a@lid'], ['b@lid']], isAdmin: () => isAdmin }) },
      activity: { nameOf: () => '' }, coins, flags, pokeGuess, stones, mark: (...about) => stones.mark(...about)
    })

    // Start flag race -> cannot start pokeguess while flag is running.
    await makeCmd().flag()
    sent.length = 0
    await makeCmd(['b@lid']).whosthat()
    assert.equal(sent[0].text, LINES.finishFirst('flag'))

    // Non-starter non-admin cannot /cancel; starter can.
    sent.length = 0
    await makeCmd(['b@lid']).cancel()
    assert.equal(sent[0].text, LINES.hangNotYours)
    assert.equal(flags.isOn('g'), true)
    sent.length = 0
    await makeCmd(['a@lid']).cancel()
    assert.equal(sent[0].text, LINES.cancelled('flag'))
    assert.equal(flags.isOn('g'), false)
    sent.length = 0
    await makeCmd(['a@lid']).cancel()
    assert.equal(sent[0].text, LINES.cancelNone)

    // Start /pokeguess (Who's That Pokémon?) race.
    sent.length = 0
    await makeCmd(['a@lid']).whosthat()
    assert.match(sent[0].text, /WHO'S THAT POKÉMON/)
    assert.equal(pokeGuess.race.reacted('g', ['a@lid'], 'A', 'm1', '🔥'), true)
    assert.equal(pokeGuess.race.reacted('g', ['b@lid'], 'B', 'm1', '⚡'), true)
    // Lobby -> begin -> round 1
    await timers.shift()()
    await timers.shift()()
    assert.ok(sent.at(-1).image)
    assert.match(sent.at(-1).caption, /\*1\/15\* who's that pokémon\?/)

    // Non-joined player can't score.
    assert.equal(playPokeGuess({ pokeGuess, chatId: 'g', sender: ['c@lid'], name: 'C', text: 'bulbasaur' }), null)

    const names = ['bulbasaur', 'ivysaur', 'venusaur', 'charmander', 'charmeleon', 'charizard', 'squirtle', 'wartortle', 'blastoise', 'caterpie', 'metapod', 'butterfree', 'weedle', 'kakuna', 'beedrill']
    for (let r = 0; r < 15; r++) {
      const [id, name] = r < 10 ? ['a@lid', 'A'] : ['b@lid', 'B']
      const res = playPokeGuess({ pokeGuess, chatId: 'g', sender: [id], name, text: names[r] })
      assert.match(res.caption, new RegExp(`\\[${r + 1}/15\\]`))
      for (const fn of timers.splice(0)) await fn()
    }
    assert.match(sent.at(-1).text, /WHO'S THAT POKÉMON\? OVER/)
    assert.equal(coins.balance('g', ['a@lid']), 220)
    assert.equal(coins.balance('g', ['b@lid']), 170)
    assert.equal(stones.winsRanking('g')[0].games.whosthat, 1)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

const race = (over = {}) => {
  const timers = [], sent = [], races = createRaces({ ask: () => 'cat', isRight: (question, text) => question === text, later: (act, ms) => { timers.push({ act, ms }); return {} }, ...over })
  const on = Object.fromEntries(['open', 'empty', 'begin', 'round', 'hint', 'late', 'broken', 'done'].map(what => [what, (...about) => { sent.push([what, ...about]); return { key: { id: 'lobby' } } }]))
  const tick = async () => { for (const { act } of timers.splice(0)) await act() }
  return { races, on, sent, timers, tick, names: () => sent.map(([what]) => what), begin: async () => { await tick(); await tick() } }
}

test('race: people join once, whichever id WhatsApp shows, and can play under the other one', async () => {
  const { races, on, sent, begin } = race()
  await races.start('g', { on })
  races.reacted('g', ['91@s.whatsapp.net'], '*A*', 'lobby', '👍')
  races.reacted('g', ['a@lid', '91@s.whatsapp.net'], 'A', 'lobby', '❤️')
  races.reacted('g', ['b@lid'], '', 'other message', '👍')
  await begin()
  assert.deepEqual(sent.find(([what]) => what === 'begin')[1].map(({ name }) => name), ['A'])
  assert.equal(races.guess('g', ['b@lid'], 'cat'), null)
  assert.equal(races.guess('g', ['91@s.whatsapp.net'], 'cat').score, 1)
  assert.equal(races.guess('g', ['91@s.whatsapp.net'], 'cat'), null)
})

test('race: nobody there, a lobby that never arrived, and stopping leave nothing behind', async () => {
  const empty = race()
  await empty.races.start('g', { on: empty.on })
  empty.races.reacted('g', ['a@lid'], 'A', 'lobby', '👍')
  empty.races.reacted('g', ['a@lid'], 'A', 'lobby', '')
  await empty.tick()
  assert.deepEqual([empty.names(), empty.races.isOn('g'), empty.timers.length], [['open', 'empty'], false, 0])

  const lost = race()
  await lost.races.start('g', { on: { ...lost.on, open: async () => null } })
  assert.equal(lost.races.isOn('g'), false)

  const stopped = race()
  await stopped.races.start('g', { on: stopped.on })
  stopped.races.reacted('g', ['a@lid'], 'A', 'lobby', '👍')
  await stopped.begin()
  stopped.races.stop('g')
  await stopped.tick()
  assert.deepEqual(stopped.names(), ['open', 'begin', 'round'])
})

test('race: the time for a round starts when its message is out, and a failed one stops nothing', async () => {
  const { races, on, timers, tick } = race()
  let out
  await races.start('g', { on: { ...on, begin: () => { throw new Error('offline') }, round: () => new Promise(resolve => { out = resolve }) } })
  races.reacted('g', ['a@lid'], 'A', 'lobby', '👍')
  await tick()
  const going = timers.shift().act()
  await new Promise(setImmediate)
  assert.equal(timers.length, 0)
  out()
  await going
  assert.deepEqual(timers.map(({ ms }) => ms), [10_000, 22_000])
})

test('race: without a question it ends, and points that were made still count', async () => {
  let left = 1
  const { races, on, sent, names, begin, tick } = race({ ask: () => left-- > 0 ? 'cat' : null })
  await races.start('g', { on })
  races.reacted('g', ['a@lid'], 'A', 'lobby', '👍')
  await begin()
  races.guess('g', ['a@lid'], 'cat')
  await tick()
  assert.deepEqual([names().at(-1), sent.at(-1)[1][0].score, races.isOn('g')], ['done', 1, false])

  const none = race({ ask: () => null })
  await none.races.start('g', { on: none.on })
  none.races.reacted('g', ['a@lid'], 'A', 'lobby', '👍')
  await none.begin()
  assert.deepEqual([none.names().at(-1), none.races.isOn('g')], ['broken', false])
})

test('/pokeguess takes another picture when one is missing', async () => {
  const art = await sharp({ create: { width: 20, height: 20, channels: 4, background: '#fc0' } }).png().toBuffer(), asked = [], sent = [], timers = []
  const pokeGuess = createPokeGuess({ pick: list => list[0], later: act => { timers.push(act); return {} }, fetchArt: async id => { asked.push(id); if (id < 3) throw new Error('404'); return art } })
  await pokeGuess.race.start('g', { on: { open: () => ({ key: { id: 'x' } }), begin() {}, round: question => { sent.push(question.name) }, hint() {} } })
  pokeGuess.race.reacted('g', ['a@lid'], 'A', 'x', '👍')
  await timers.shift()(); await timers.shift()()
  assert.deepEqual([asked, sent], [[1, 2, 3], ['venusaur']])
  assert.equal(pokeGuess.isSpoiled('g', "that's Venusaur, easy"), true)
  assert.equal(pokeGuess.isSpoiled('g', 'no idea'), false)
})

test('the bot does not help in a race, and starts no second game when asked in words', async () => {
  const sent = [], flags = createFlags({ pick: list => list[0], later: (act, ms) => { if (ms !== 22_000 && ms !== 10_000) setImmediate(act); return {} } }), bomb = { isOn: () => false, isLobby: () => false, open: () => sent.push('opened') }
  const handle = createBot({ gemini: { chat: async () => 'its India bro', isForBot: async () => true }, state: { isAiOn: () => true }, flags, bomb })
  const say = async prompt => { sent.length = 0; await handle({ chatId: 'g', chat: { isGroup: true }, request: { prompt, command: readCommand(prompt), isOwner: true, sender: ['a@lid'], quotedText: '', attachments: [] }, send: async ({ text }) => { sent.push(text) } }); return sent.at(-1) }
  await flags.race.start('g', { on: { open: () => ({ key: { id: 'x' } }), begin() {}, round() {}, hint() {} } })
  flags.race.reacted('g', ['a@lid'], 'A', 'x', '👍')
  // Between two flags there is nothing to tell either.
  assert.equal(await say('whats the flag'), LINES.raceNoHelp)
  while (!flags.race.current('g')) await new Promise(setImmediate)
  assert.equal(await say('whats the flag'), LINES.raceNoHelp)
  assert.equal(await say('lol'), LINES.raceNoHelp)
  assert.ok(flags.race.current('g'))
  assert.equal(await say('play bomb with me'), LINES.finishFirst('flag'))
})

test('/add finds the phone number between dates, prices and codes', () => {
  const same = ['9876543210', '098765 43210', '+91 98765 43210', '00919876543210', 'party on 2026-12-28, call 9876543210', 'paid 1500 9876543210 pls add', '1. 9876543210', '+91 98765 43210 (12:30)',
    'otp is 48392017, my no is 9876543210', '9876543210\n9123456780', '9876543210 1230', '28-12-2026 9876543210', 'https://wa.me/919876543210?text=hi']
  for (const text of same) assert.equal(readNumber(text), '919876543210', text)
  assert.equal(readNumber('+44 7911 123456'), '447911123456')
  assert.equal(readNumber('his uk one is +44 7911 123456 ok'), '447911123456')
  for (const text of ['', 'add him', '2026-12-28', '28/12/2026', '@123456789012345', 'order 4839201']) assert.equal(readNumber(text), '', text)
})

test('a contact card is only read for /add, with the number WhatsApp knows', () => {
  const card = vcard => ({ contactMessage: { displayName: 'x', vcard } }), key = { remoteJid: 'g@g.us', id: 'm', participant: 'a@lid' }
  const read = vcard => evaluate({ key, me: { id: '1@s.whatsapp.net' }, isGroupOn: true, isOpen: true, isRegistered: () => true, isBotMessage: () => false,
    message: { extendedTextMessage: { text: '/add', contextInfo: { stanzaId: 'q', participant: 'b@lid', quotedMessage: card(vcard) } } } }).quotedNumbers[0]
  assert.equal(read('BEGIN:VCARD\nN:Patel;Raj;;;\nFN:Raj Patel\nTEL;waid=919876543210:+91 98765 43210\nEND:VCARD'), '+919876543210')
  assert.equal(read('N:X\nTEL;type=HOME:022 2345 6789\nitem1.TEL;type=CELL;waid=447911123456:07911 123456'), '+447911123456')
  assert.equal(read('N:X\nTEL:98765 43210'), '98765 43210')
  assert.equal(readMessage(card('TEL:98765 43210')).text, '')
})

test('welcome greets everyone who joined within a moment in one message, and never itself', async () => {
  const sent = [], timers = [], groups = { g: { on: true, text: 'hi {user}\nbe nice' }, off: { on: false }, plain: { on: true, text: '' } }
  const joined = createWelcome({ state: { isGroupOn: () => true, welcomeOf: chat => groups[chat] }, tell: (chat, content) => sent.push([chat, content]), isMe: id => id === 'me@lid', later: act => { timers.push(act) } })
  const notice = (type, ...ids) => ({ messageStubType: proto.WebMessageInfo.StubType[type], messageStubParameters: ids.map(id => JSON.stringify({ id })) })
  assert.deepEqual(joinedIn(notice('GROUP_PARTICIPANT_REMOVE', 'a@lid')), [])
  assert.deepEqual(joinedIn({ message: {} }), [])
  joined('g', joinedIn(notice('GROUP_PARTICIPANT_ADD', 'a@lid', 'me@lid')))
  joined('g', joinedIn(notice('GROUP_PARTICIPANT_INVITE', 'b@lid')))
  joined('off', ['c@lid']); joined('plain', ['me@lid']); joined('plain', ['c@lid'])
  for (const act of timers) act()
  assert.deepEqual(sent, [['g', { text: 'hi @a, @b\nbe nice', mentions: ['a@lid', 'b@lid'] }], ['plain', { text: LINES.welcomeDefault('@c'), mentions: ['c@lid'] }]])
})

test('/help opens the page of a command, and only a whole request for help opens anything', async () => {
  assert.match(help(false, 'flag'), /GAMES/)
  assert.match(help(false, 'language'), /GROUP ADMINS/)
  assert.match(help(false, 'update'), /no category/)
  assert.match(help(true, 'update'), /OWNER/)
  assert.match(help(false, '?'), /no category/)
  assert.deepEqual(['tools', 'games', 'me', 'karo', undefined].map(isHelpTopic), [true, true, false, false, false])
  const sent = [], handle = createBot({ gemini: { chat: async () => 'sure' }, state: { isAiOn: () => true } })
  for (const prompt of ['help me with maths', 'help games']) await handle({ chatId: 'd', request: { prompt, command: null, sender: ['a@lid'], quotedText: '', attachments: [] }, send: async ({ text }) => { sent.push(text) } })
  assert.equal(sent[0], 'sure')
  assert.match(sent[1], /GAMES/)
})

test('/resize gives exact sizes, never a bigger file, and says when it cannot go lower', async () => {
  const noise = (width, height) => sharp(randomBytes(width * height * 3), { raw: { width, height, channels: 3 } }).jpeg({ quality: 90 }).toBuffer()
  const photo = await noise(900, 600), small = await noise(200, 200), size = async spec => { const { width, height } = await resizeImage(photo, spec); return [width, height] }
  assert.deepEqual(await size({ width: 413, height: 531 }), [413, 531])
  assert.deepEqual(await size({ width: 1000, height: 1000 }), [1000, 1000])
  assert.deepEqual(await size({ maxSide: 300 }), [300, 200])
  assert.equal(parseResize('9000x9000'), null)
  const sent = [], handle = createBot({ gemini: {}, state: { isOpen: () => true } })
  const run = async (prompt, data = photo) => { await handle({ chatId: 't', request: { prompt, command: readCommand(prompt), sender: ['a@lid'], quotedText: '', attachments: [{ kind: 'image', bytes: 1, data }] }, send: async content => { sent.push(content) } }); return sent.pop() }
  assert.equal((await run('/resize 14mb')).text, LINES.resizeFits(formatSize(photo.length)))
  assert.match((await run('/resize 1kb', small)).caption, new RegExp(LINES.resizeLeast))
})

test('/compress shrinks PDFs from other programs, and a made-up object number costs nothing', async () => {
  const photo = await makeNoiseImage(1200, 900), pdf = (await makePdf([() => photo], 'x')).toString('latin1')
  // Only the parts the offsets don't matter for: it looks objects up by their number.
  for (const [what, changed] of [['a list of filters', pdf.replace('/Filter /DCTDecode', '/Filter [/DCTDecode]')], ['a colour profile', pdf.replace('/DeviceRGB', '[/ICCBased 9 0 R]')], ['the length elsewhere', pdf.replace(/\/Length (\d+)(?=[^>]*>>\s*stream\r?\n\xff\xd8)/, '/Length 90 0 R').replace('\nxref', `\n90 0 obj\n${/Length (\d+)[^>]*>>\s*stream\r?\n\xff\xd8/.exec(pdf)[1]}\nendobj\n\nxref`)]]) {
    assert.notEqual(changed, pdf, what)
    const { bytes, originalBytes } = await compressPdf(Buffer.from(changed, 'latin1'))
    assert.ok(bytes < originalBytes * 0.8, what)
  }
  assert.deepEqual(await compressPdf(Buffer.from(pdf.replace('\nxref', '\n25000000 0 obj\nnull\nendobj\n\nxref'), 'latin1')), { reason: 'locked' })
})

test('a picture or sound never goes to the AI that cannot see or hear it', () => {
  for (const type of ['image', 'audio']) assert.equal(hasMedia({ input: [{ type }, { type: 'text', text: 'read it' }] }), true)
  assert.equal(hasMedia({ input: 'just text' }), false)
})

test('photos sent as a file count as photos', () => {
  assert.equal(readMessage({ documentMessage: { mimetype: 'image/png', fileName: 'a.png', fileLength: 5 } }).media.kind, 'image')
  assert.equal(readMessage({ documentMessage: { mimetype: 'application/zip', fileName: 'a.zip' } }).media, null)
})

test('/readqr sends a small file, and /tldr cannot be used to cheat', async () => {
  let form
  await readQrCode(await makeNoiseImage(1600, 1200), { post: async (_url, { body }) => { form = body; return Response.json([]) } })
  assert.equal(form.get('file').type, 'image/jpeg')
  assert.ok(form.get('file').size < 1024 * 1024)
  const sent = [], flags = createFlags({ pick: list => list[0], later: () => ({}) }), handle = createBot({ gemini: { summarize: async () => '- the flag is india' }, state: {}, flags })
  flags.start('g', {})
  await handle({ chatId: 'g', request: { prompt: '/tldr', command: readCommand('/tldr'), sender: ['a@lid'], quotedText: 'which country has this flag? '.repeat(3), attachments: [] }, send: async ({ text }) => { sent.push(text) } })
  assert.match(sent[0], /no coins for anyone/)
  assert.equal(flags.isOn('g'), false)
})

test('hitting the bot and stealing odd stickers', async () => {
  const sent = [], handle = createBot({ gemini: {}, state: { isOpen: () => true }, fetchReaction: async () => Buffer.from('x') })
  const run = async (prompt, over = {}) => { await handle({ chatId: 'g', weeb: over.weeb ?? true, chat: { isGroup: true, me: ['bot@lid'], group: async () => ({ isAdmin: () => Boolean(over.admin) }) }, request: { prompt, command: readCommand(prompt), sender: ['a@lid'], quotedText: '', attachments: [], targets: [], ...over }, send: async content => { sent.push(content) } }); return sent.pop() }
  assert.equal((await run('/hug @bot', { tagsMe: true })).caption, '@a hugged @bot')
  assert.equal((await run('/cry')).caption, '@a is crying')
  assert.equal((await run('/kick @b', { weeb: false, admin: true, targets: ['b@lid'] })).text, LINES.kickMoved)
  assert.equal((await run('/profile @bot', { tagsMe: true })).text, LINES.profileMe)
  assert.equal((await run('/steal a | b', { attachments: [{ kind: 'sticker', data: Buffer.from('PK a zip file, not a sticker') }] })).text, LINES.stealCant)
})
