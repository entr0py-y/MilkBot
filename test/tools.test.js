import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { proto } from 'baileys'
import sharp from 'sharp'
import { renderPaper } from '../src/board.js'
import { fetchAnimeGif } from '../src/anime.js'
import { createBot } from '../src/bot.js'
import { createCoins } from '../src/coins.js'
import { createClosest, inUnits, judge, numberIn } from '../src/closest.js'
import { createMath, sum } from '../src/math.js'
import { birthdayCommands, daysUntil, dueIn, readDay, wish } from '../src/birthday.js'
import { createPeople } from '../src/people.js'
import { readCommand, readNumber, runCommand } from '../src/commands.js'
import { createFlags } from '../src/flags.js'
import { createGemini } from '../src/gemini.js'
import { gifToSticker } from '../src/media.js'
import { labelSticker } from '../src/label.js'
import { createPhotos } from '../src/photos.js'
import { compressPdf, makePdf } from '../src/pdf.js'
import { createRaces } from '../src/race.js'
import { playCommands, playFlag, playPokeGuess, runningGame } from '../src/play.js'
import { createPokeGuess, makeReveal, makeSilhouette, createPokeZoom, makeCloseUps } from '../src/pokeguess.js'
import { NUMBERS } from '../src/numbers.js'
import { hasMedia } from '../src/nvidia.js'
import { renderProfileCard } from '../src/profile.js'
import { qrPicture } from '../src/qr.js'
import { createSeen } from '../src/seen.js'
import { createState } from '../src/state.js'
import { createStones } from '../src/stones.js'
import { answerLine } from '../src/marry.js'
import { ITEMS } from '../src/shop.js'
import { createActivity } from '../src/activity.js'
import { openStore } from '../src/store.js'
import { formatSize, parseResize, resizeImage } from '../src/tools.js'
import { evaluate, readMessage } from '../src/trigger.js'
import { asksHowTo, help, isHelpTopic, LINES, systemPrompt } from '../src/voice.js'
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


test('/compress, /resize, /ocr, /transcribe commands work end-to-end', async () => {
  const photo = await makeNoiseImage(1200, 900)
  const pdf = await makePdf([() => photo], 'lecture')
  const wav = makeWav(0.3)
  let reply = 'Hello from image'
  const gemini = createGemini({ interactions: { create: async () => ({ output_text: reply, steps: [] }) } })
  const sent = []
  const handle = createBot({
    gemini,
    state: { isOpen: () => true }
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

test('fetchAnimeGif and /kiss, /hug, /pat send animated stickers in weeb mode', async () => {
  // Wide like the real ones, and moving.
  const frames = Buffer.concat(['#f7b', '#4af', '#fd5', '#5c8'].map(colour => Buffer.alloc(160 * 90 * 3, Buffer.from([...colour.slice(1)].map(digit => parseInt(digit + digit, 16))))))
  const fakeGif = await sharp(frames, { raw: { width: 160, height: 360, channels: 3, pageHeight: 90 } }).gif({ delay: [200, 200, 200, 200] }).toBuffer()
  const webp = await gifToSticker(fakeGif), { format, width, pageHeight, pages } = await sharp(webp, { animated: true }).metadata()
  assert.deepEqual([format, width, pageHeight, pages > 1, webp.length < 500_000], ['webp', 512, 512, true, true])
  // Anything that isn't a GIF, like a playlist that opens other files, is refused.
  await assert.rejects(gifToSticker(Buffer.from('#EXTM3U\n#EXTINF:1,\nfile:///etc/hosts\n')), /could not be converted/)

  const fetched = await fetchAnimeGif('hug', {
    get: async url => url.includes('api.otakugifs.xyz')
      ? Response.json({ url: 'https://cdn.otakugifs.xyz/gifs/hug/sample.gif' })
      : url.includes('cdn.otakugifs.xyz') ? new Response(fakeGif) : new Response('', { status: 503 }),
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
  const handle = createBot({ gemini: {}, state: { isOpen: () => true }, fetchReaction: async () => webp })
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
  const DID = { '/kiss': 'kissed @b', '/hug': 'hugged @b', '/pat': 'patted @b', '/punch': 'punched @b', '/kick': 'kicked @b', '/slap': 'slapped @b', '/bonk': 'bonked @b', '/cuddle': 'cuddled @b', '/bite': 'bit @b', '/cry': 'made @b cry', '/blush': 'blushed at @b', '/wave': 'waved at @b' }
  for (const [prompt, did] of Object.entries(DID)) {
    await run(`${prompt} @b`)
    // The sticker first, then who did it.
    assert.ok(sent[0].sticker.equals(labelSticker(webp)), prompt)
    assert.deepEqual(sent.slice(1), [{ text: `@a ${did}`, mentions: ['a@lid', 'b@lid'] }], prompt)
  }
  for (const [prompt, did] of [['/cry', 'is crying'], ['/blush', 'is blushing'], ['/wave', 'waved at everyone']]) {
    await run(prompt, { targets: [] })
    assert.deepEqual([Boolean(sent[0].sticker), sent[1]], [true, { text: `@a ${did}`, mentions: ['a@lid'] }], prompt)
  }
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
      activity: { nameOf: () => 'Zafkiel', ranking: () => [{ ids: ['b@lid'], count: 42 }], everywhere: () => 42 },
      people: createPeople({ store: { data: {}, save() {} } }),
      coins: { balance: (_c, ids) => ids.includes('b@lid') ? 550 : 100, standing: () => ({ rank: 1, people: 2 }) },
      cards: { everywhere: () => [{ n: 1 }, { n: 2 }, { n: 3 }], isUnnamed: () => false, isSpoiled: () => false },
      stones: { of: () => [{ has: true }, { has: true }, { has: false }], pageOf: ids => `page-of-${ids[0]}` },
      poke: { progress: () => ({ badges: 1, dex: 12 }) },
      pageLink: code => `https://milk.example/p/${code}`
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
    assert.deepEqual([meta.format, meta.width, meta.height], ['jpeg', 1080, 1920])
    assert.ok(prof.image.length < 400_000)
    assert.equal(prof.caption, "@b's profile\n🔗 https://milk.example/p/page-of-b@lid")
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
    // Three players: 20% more than the base prizes.
    assert.match(finalMsg, /🥇 A: \*8\* \(\+145/)
    assert.match(finalMsg, /🥈 B: \*4\* \(\+85/)
    assert.match(finalMsg, /🥉 C: \*3\* \(\+50/)
    assert.equal(coins.balance('g', ['a@lid']), 245)
    assert.equal(coins.balance('g', ['b@lid']), 185)
    assert.equal(coins.balance('g', ['c@lid']), 150)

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
    assert.equal(stones.winsRanking([['a@lid'], ['b@lid'], ['c@lid']])[0].games.whosthat, 1)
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
  assert.match(help(false, 'flag'), /FLAG RACE/)
  assert.match(help(false, 'daily'), /DAILY/)
  assert.match(help(false, 'language'), /`\/language hinglish`/)
  assert.match(help(false, 'update'), /no command/)
  assert.match(help(true, 'update'), /`\/update` updates me/)
  assert.match(help(false, '?'), /no command/)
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

test('/tldr cannot be used to cheat', async () => {
  const sent = [], flags = createFlags({ pick: list => list[0], later: () => ({}) }), handle = createBot({ gemini: { summarize: async () => '- the flag is india' }, state: {}, flags })
  flags.start('g', {})
  await handle({ chatId: 'g', request: { prompt: '/tldr', command: readCommand('/tldr'), sender: ['a@lid'], quotedText: 'which country has this flag? '.repeat(3), attachments: [] }, send: async ({ text }) => { sent.push(text) } })
  assert.match(sent[0], /no coins for anyone/)
  assert.equal(flags.isOn('g'), false)
})

test('hitting the bot and stealing odd stickers', async () => {
  const sent = [], handle = createBot({ gemini: {}, state: { isOpen: () => true }, fetchReaction: () => sharp({ create: { width: 8, height: 8, channels: 3, background: '#fff' } }).webp().toBuffer() })
  const run = async (prompt, over = {}) => { await handle({ chatId: 'g', weeb: over.weeb ?? true, chat: { isGroup: true, me: ['bot@lid'], group: async () => ({ isAdmin: () => Boolean(over.admin) }) }, request: { prompt, command: readCommand(prompt), sender: ['a@lid'], quotedText: '', attachments: [], targets: [], ...over }, send: async content => { sent.push(content) } }); return sent.pop() }
  assert.equal((await run('/hug @bot', { tagsMe: true })).text, '@a hugged @bot')
  assert.equal((await run('/cry')).text, '@a is crying')
  assert.equal((await run('/kick @b', { weeb: false, admin: true, targets: ['b@lid'] })).text, LINES.kickMoved)
  assert.equal((await run('/profile @bot', { tagsMe: true })).text, LINES.profileMe)
  assert.equal((await run('/steal a | b', { attachments: [{ kind: 'sticker', data: Buffer.from('PK a zip file, not a sticker') }] })).text, LINES.stealCant)
})

test('/closest reads numbers the way people type them, and leaves normal talk alone', () => {
  const metres = { unit: 'metres' }
  for (const [text, value] of [['8,849 m', 8849], ['around 9000 bro', 9000], ['~8k', 8000], ['8.8k', 8800], ['*8849*!!', 8849], ['maybe 10 thousand metres', 10_000], ['१२०', 120], ['1,00,000', 100_000], ['three', 3], ['0', 0]]) assert.equal(numberIn(text, metres), value, text)
  for (const text of ['2 min', '10-20', 'g1', 'brb 5', '5 of you are dumb', '', '/bet 50', '3 idiots', '12/4', 'ok', '9'.repeat(400)]) assert.equal(numberIn(text, metres), null, text)
  for (const text of ['200..', '200,', '200 🤷‍♂️', '200 👍🏽', 'bhai 200', 'bro 200', 'ig 200', 'ok 200', 'i think it is 200', 'my guess is 200', 'ans 200', 'ans: 200', 'almost 200', '200+', '200ish', '200 pakka', '200 hi hoga', '200 lagta hai', '200 haha', 'in 200']) assert.equal(numberIn(text, metres), 200, text)
  for (const text of ['-273', 'minus 273 degrees', '273']) assert.equal(numberIn(text, { unit: '°C', question: 'how many degrees below zero' }), 273, text)
  assert.equal(numberIn('-273', metres), null)
  assert.deepEqual(['3 lakh km/s', '300000 km/s'].map(text => numberIn(text, { unit: 'km' })), [300_000, 300_000])
  assert.deepEqual(['13.8 bn years', '13.8 billion yrs', '13.8'].map(text => numberIn(text, { unit: 'billion years' })), [13.8, 13.8, 13.8])
  assert.equal(numberIn('2 lakh km', { unit: 'km' }), 200_000)
  assert.equal(numberIn('13.8 billion', { unit: 'billion years' }), 13.8)
  assert.equal(numberIn('$500', { unit: 'dollars' }), 500)
  assert.deepEqual([inUnits(86400, { unit: 'seconds' }), inUnits(1969, { isYear: true }), inUnits(4.54, { unit: 'km' }, false)], ['86,400 seconds', '1969', '4.54'])
})

test('/closest questions are all different and have a sensible answer', () => {
  assert.ok(NUMBERS.length >= 200)
  assert.equal(new Set(NUMBERS.map(({ question }) => question)).size, NUMBERS.length)
  for (const { question, answer, unit, isYear } of NUMBERS) {
    assert.ok(Number.isFinite(answer) && answer >= 0 && !question.endsWith('?') && question.length < 100, question)
    // Whoever types the answer as it's shown has to be right.
    assert.equal(numberIn(inUnits(answer, { unit, isYear }), { unit }), answer, question)
  }
})

test('/closest gives the point to the nearest, two when it is exact, and the first one in a tie', () => {
  const play = values => judge({ answer: 100 }, values.map((value, at) => ({ name: 'abcd'[at], value }))).map(({ name, points }) => `${name}${points}`).join(' ')
  assert.equal(play([90, 105, 200]), 'b1 a0 c0')
  assert.equal(play([110, 90]), 'a1 b0')
  assert.equal(play([99, 100, 100]), 'b2 c0 a0')
  assert.equal(play([]), '')
})

test('/closest plays from the lobby to the coins, and nobody can change their number', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'wa-cl-'))
  try {
    const coins = createCoins(path.join(dir, 'coins.json')), stones = createStones({ store: openStore(path.join(dir, 'stones.json')) })
    const questions = Array.from({ length: 20 }, (_, n) => ({ question: `how many ${n}`, answer: 50, unit: 'bones', isYear: false })), store = openStore(path.join(dir, 'closest.json'))
    let timers = []
    const sent = [], closest = createClosest({ store, questions, pick: list => list[0], later: (act, ms) => { timers.push({ act, ms }); return {} } })
    const tick = async (most = Infinity) => { const due = timers.filter(({ ms }) => ms <= most); timers = timers.filter(({ ms }) => ms > most); for (const { act } of due) await act() }
    const command = (sender, args = '') => playCommands({
      request: { sender, targets: [] }, args, chatId: 'g', say: async text => { sent.push(text) }, send: async ({ text }) => { sent.push(text); return { key: { id: `m${sent.length}` } } },
      chat: { isGroup: true, group: async () => ({ people: [], isAdmin: () => false }) }, activity: { nameOf: () => '' }, coins, closest, stones, mark: (...about) => stones.mark(...about)
    })
    await command(['a@lid']).closest()
    assert.match(sent[0], /CLOSEST, 10 questions/)
    await command(['b@lid']).closest()
    assert.equal(sent.at(-1), LINES.closestRace.on)
    // One person alone would win everything.
    closest.race.reacted('g', ['a@lid'], 'A', 'm1', '🔥')
    await tick()
    assert.deepEqual([sent.at(-1), closest.isOn('g')], [LINES.closestRace.empty, false])

    sent.length = 0
    await command(['a@lid']).closest()
    for (const [id, name] of [['a@lid', 'A'], ['b@lid', 'B'], ['c@lid', 'C']]) closest.race.reacted('g', [id], name, 'm1', '🔥')
    await tick(); await tick()
    assert.equal(sent.at(-1), '*1/10* how many 0?')
    assert.equal(closest.isGuess('g', 'hello'), false)
    assert.equal(closest.guess('g', ['x@lid'], '50'), null)
    closest.guess('g', ['a@lid'], '40')
    assert.equal(closest.guess('g', ['a@lid'], '50'), null)
    closest.guess('g', ['b@lid'], '1,000')
    assert.equal(sent.at(-1), '*1/10* how many 0?')
    // The last one in ends the round early, and the old clock does nothing any more.
    closest.guess('g', ['c@lid'], '61 bones')
    await new Promise(setImmediate)
    assert.equal(sent.at(-1), "[1/10] it's *50 bones*\n🎯 A: 40, closest (1 so far)\nC: 61\nB: 1,000")
    await tick()
    assert.equal(sent.at(-1), '*2/10* how many 1?')
    assert.equal(closest.isSpoiled('g', 'easy, 50 of them'), true)
    assert.equal(closest.isSpoiled('g', 'like 500 maybe'), false)
    assert.equal(closest.asksForHelp('g', 'how many is it'), true)
    assert.equal(closest.asksForHelp('g', 'you are annoying'), false)
    for (let round = 2; round <= 10; round++) {
      if (round < 10) closest.guess('g', ['b@lid'], '50')
      await tick(); await tick()
    }
    assert.equal(sent.at(-2), "[10/10] it's *50 bones*\nnobody even tried")
    assert.equal(sent.at(-1), '*🏁 CLOSEST OVER*\n🥇 B: *16* (+145 🪙)\n🥈 A: *1* (+85 🪙)\n3. C: *0*')
    assert.equal(stones.winsRanking([['a@lid'], ['b@lid'], ['c@lid']])[0].games.closest, 1)
    assert.equal(closest.isOn('g'), false)

    // After a restart the same questions don't come right back.
    const again = createClosest({ store: openStore(path.join(dir, 'closest.json')), questions, pick: list => list[0], later: (act, ms) => { timers.push({ act, ms }); return {} } })
    timers = []
    await again.race.start('g', { on: { open: () => ({ key: { id: 'x' } }), begin() {}, round: ({ question }) => { sent.push(question) } } })
    for (const id of ['a@lid', 'b@lid']) again.race.reacted('g', [id], id, 'x', '👍')
    await tick(); await tick()
    assert.equal(sent.at(-1), 'how many 10')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('/groups: the owner sees and changes every group from the private chat', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'wa-gr-'))
  try {
    const file = path.join(dir, 'state.json'), state = createState(file), sent = [], left = [], forgot = [], on = new Set()
    const cards = { isOn: jid => on.has(jid), turnOn: jid => on.add(jid), turnOff: jid => on.delete(jid) }, activity = { ranking: () => [{ count: 30 }, { count: 12 }] }
    const chat = { isGroup: false, leaveBehind: jid => left.push(jid), forgetTalk: jid => forgot.push(jid), lookAt: async jid => { if (jid === '2@g.us') throw new Error('forbidden'); return { name: 'New name', people: [['a'], ['b']], botIsAdmin: true, game: 'flag' } } }
    const run = async (prompt, over = {}) => { sent.length = 0; await runCommand({ command: readCommand(prompt.replace(/\s+/g, ' ')), request: { sender: ['o@lid'], isOwner: true, attachments: [], quotedText: '', raw: prompt, ...over }, chatId: 'o@lid', send: async ({ text }) => { sent.push(text) }, chat: { ...chat, ...over.chat }, state, cards, activity }); return sent.join('\n') }
    assert.equal(await run('/groups'), LINES.groupsNone)
    state.addGroup('1@g.us', 'One'); state.addGroup('2@g.us', 'Two', 'hinglish')
    assert.match(await run('/groups'), /ON IN 2 GROUPS\*\n\n\*g1\* One\n> english, ai on, registered only\n\*g2\* Two\n> hinglish/)
    assert.equal(await run('/groups', { isOwner: false }), LINES.ownerOnly)
    assert.equal(await run('/groups', { chat: { isGroup: true } }), LINES.dmOnly)

    assert.match(await run('/group g1'), /\*g1\* New name\n3 people, i'm an admin\n42 messages in the last 7 days\nplaying \/flag right now/)
    assert.equal(state.groups()[0].name, 'New name')
    assert.match(await run('/group 2'), /\*g2\* Two\ncouldn't look inside/)

    assert.equal(await run('/group g2 weebmode=on ai off, english cards on'), '*g2* Two\nweeb: *on*\nai: *off*\nlanguage: *english*\ncards: *on*')
    assert.deepEqual([state.isWeeb('2@g.us'), state.isAiOn('2@g.us'), state.languageOf('2@g.us'), on.has('2@g.us'), forgot], [true, false, 'english', true, ['2@g.us']])
    assert.deepEqual([state.isWeeb('1@g.us'), state.isAiOn('1@g.us')], [false, true])
    await run('/group G1 everyone on recap off')
    assert.deepEqual([state.isOpen('1@g.us'), state.recapOf('1@g.us').off], [true, true])
    await run('/group g1 welcome hi {user}\n1. no spam')
    assert.deepEqual(state.welcomeOf('1@g.us'), { on: true, text: 'hi {user}\n1. no spam' })
    await run('/group g1 welcome off')
    assert.equal(state.welcomeOf('1@g.us').on, false)

    await run('/group g1 welcome hi {user}')
    for (const word of ['= off', 'disable', '=off', 'stop']) { state.setWelcome('1@g.us', { on: true }); await run(`/group g1 welcome ${word}`); assert.deepEqual(state.welcomeOf('1@g.us'), { on: false, text: 'hi {user}' }, word) }
    await run('/group g1 welcome enable')
    assert.deepEqual(state.welcomeOf('1@g.us'), { on: true, text: 'hi {user}' })
    assert.match(help(true, 'groups'), /`\/groups`/)
    assert.doesNotMatch(help(false, 'groups'), /`\/groups`/)

    // Half understood changes nothing at all.
    assert.equal(await run('/group g1 ai off banana on'), LINES.groupHow(1))
    assert.equal(await run('/group g1 ai hinglish'), LINES.groupHow(1))
    assert.equal(state.isAiOn('1@g.us'), true)
    assert.equal(await run('/group g9'), LINES.groupUnknown('9'))
    assert.equal(await run('/group what'), LINES.groupHow(1))

    assert.equal(await run('/group g1 leave'), LINES.groupLeave(1))
    assert.equal(await run('/group g1 unregister'), LINES.groupOff('New name'))
    assert.deepEqual([state.isGroupOn('1@g.us'), left], [false, ['1@g.us']])
    // A code never moves to another group, also after a restart.
    const later = createState(file)
    later.addGroup('3@g.us', 'Three'); later.addGroup('1@g.us', 'One')
    assert.deepEqual(later.coded().map(({ jid, code }) => [jid, code]), [['1@g.us', 1], ['2@g.us', 2], ['3@g.us', 3]])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('/pdf3 takes the photos of the last 3 minutes', async () => {
  let time = 0
  const photos = createPhotos({ now: () => time }), at = async (minute, act) => { time = minute * 60_000; return act() }, sent = []
  const picture = await sharp({ create: { width: 20, height: 20, channels: 3, background: '#888' } }).jpeg().toBuffer()
  const run = async prompt => { sent.length = 0; await runCommand({ command: readCommand(prompt), request: { sender: ['a@lid'], isOwner: true, attachments: [], quotedText: '' }, chatId: 'g', send: async content => { sent.push(content) }, chat: { isGroup: true }, photos, load: async () => picture }); return sent[0].text ?? `${sent[0].fileName}: ${sent[0].caption}` }
  const fill = async () => { photos.used('g', 'a@lid', photos.of('g', 'a@lid', 60)); for (const minute of [0, 15, 18, 19.5]) await at(minute, () => photos.add('g', 'a@lid', { minute }, `${minute}`)); time = 20 * 60_000 }
  const pages = async prompt => { await fill(); return run(prompt) }
  assert.equal(await pages('/pdf1'), `photos.pdf: ${LINES.pdfDone(1)}`)
  assert.equal(await pages('/pdf3'), `photos.pdf: ${LINES.pdfDone(2)}`)
  assert.equal(await pages('/pdf3 physics notes'), `physics notes.pdf: ${LINES.pdfDone(2)}`)
  assert.equal(await pages('/pdf 3'), `photos.pdf: ${LINES.pdfDone(2)}`)
  assert.equal(await pages('/PDF3min'), `photos.pdf: ${LINES.pdfDone(2)}`)
  assert.equal(await pages('/pdf'), `photos.pdf: ${LINES.pdfDone(3)}`)
  assert.equal(await pages('/pdf30'), `photos.pdf: ${LINES.pdfDone(4)}`)
  assert.equal(await pages('/pdf 3 idiots'), `3 idiots.pdf: ${LINES.pdfDone(3)}`)
  // The ones that were used are gone, the older ones are still there.
  await pages('/pdf3')
  assert.equal(await run('/pdf3'), LINES.pdfNone(3))
  assert.equal(await run('/pdf'), `photos.pdf: ${LINES.pdfDone(1)}`)
  await fill()
  assert.equal(await run('/pdf cancel'), LINES.pdfCancelled)
  assert.equal(await run('/pdf60'), LINES.pdfNone(60))
})

test('/closest: the bot keeps the answer to itself, also a nearly right one, and still talks normally', async () => {
  const start = async asked => {
    const timers = [], closest = createClosest({ questions: [NUMBERS.find(({ question }) => question.includes(asked))], later: act => { timers.push(act); return {} } })
    let shown
    await closest.race.start('g', { on: { open: () => ({ key: { id: 'x' } }), begin() {}, round: () => new Promise(resolve => { shown = resolve }) } })
    for (const id of ['a@lid', 'b@lid']) closest.race.reacted('g', [id], id, 'x', '👍')
    await timers.shift()()
    const going = timers.shift()()
    await new Promise(setImmediate)
    // Meant for the question before, because this one isn't out yet.
    assert.equal(closest.guess('g', ['a@lid'], '206'), null)
    shown(); await going
    return closest
  }
  const everest = await start('mount everest')
  assert.equal(everest.race.hasSaid('g', ['a@lid']), false)
  assert.deepEqual(everest.guess('g', ['a@lid'], '9000'), { value: 9000 })
  assert.deepEqual([everest.race.hasSaid('g', ['a@lid']), everest.race.hasSaid('g', ['b@lid'])], [true, false])
  for (const text of ['8,848 m, google karna seekh le', 'around 8.8k', '8848.86 metres']) assert.equal(everest.isSpoiled('g', text), true, text)
  for (const text of ['you have 2 brain cells', 'im 100% sure you lose', 'in 2026 bro?']) assert.equal(everest.isSpoiled('g', text), false, text)
  for (const text of ['how many is it', 'kitna hai', 'whats the answer', 'how tall is everest', 'everest kitna metres hai', 'hint de']) assert.equal(everest.asksForHelp('g', text), true, text)
  for (const text of ['kitna bolta hai tu', 'how old are you', 'how much do you love me', 'google is better than you', 'kitna close tha yaar', 'shut up']) assert.equal(everest.asksForHelp('g', text), false, text)

  const light = await start('light travel')
  assert.equal(light.isSpoiled('g', 'roughly 3 lakh km/s'), true)
  const china = await start('time zones does china')
  assert.equal(china.isSpoiled('g', 'no one likes you'), false)
  assert.equal(china.isSpoiled('g', 'just one time zone lol'), true)
  const wall = await start('berlin wall')
  assert.deepEqual([wall.isSpoiled('g', 'around 1990'), wall.isSpoiled('g', 'happy 2027')], [true, false])
})

test('/profile draws every kind of name and number without any text left for the image library', async () => {
  const blank = await renderProfileCard({ name: '' })
  for (const name of ['Asha', 'आशा कुमारी', '🔥🔥', '李雷', 'Samantha Jaykumar (work phone)', '(((', 'W'.repeat(60), '𝓢𝓪𝓶', 'a & <b>']) {
    const { width, height } = await sharp(await renderProfileCard({ name, line: 'x', coins: 1e9, coinRank: 120, cards: 731, stones: 36, messages: 99999, caught: 386, avatar: Buffer.from('no picture'), spouse: { name, avatar: null }, cloth: 'midnight', tape: 'gone', beads: 'WWWWWWWW' })).metadata()
    assert.deepEqual([width, height], [1080, 1920], name)
  }
  assert.ok(blank.length > 10_000)
  const numbers = { messages: 50, coins: 100, rank: 2, people: 5, cards: 0, stones: 0 }, lines = [{}, { rank: 1 }, { rank: 5 }, { messages: 0 }, { messages: 5 }, { messages: 900 }, { coins: 3 }, { stones: 30 }, { cards: 40 }].map(change => LINES.profileLine({ ...numbers, ...change }))
  assert.equal(new Set(lines).size, lines.length)
  // Alone in a group, being the richest and the poorest means nothing.
  assert.equal(LINES.profileLine({ ...numbers, rank: 1, people: 1 }), lines[0])
})

/** The whole bot with real wallets and records, for people in two groups. */
function together() {
  const dir = mkdtempSync(path.join(tmpdir(), 'wa-together-')), file = path.join(dir, 'people.json'), world = { time: Date.now(), verdict: 'ok' }, sent = [], photos = []
  const members = [['a@lid', '91@s.whatsapp.net'], ['b@lid'], ['c@lid']]
  const coins = createCoins(path.join(dir, 'coins.json')), people = createPeople({ store: openStore(file), now: () => world.time }), activity = createActivity({ file: path.join(dir, 'activity.json') })
  for (const chat of ['g', 'h']) for (const [ids, name] of [[members[0], 'Asha'], [members[1], 'Bo'], [members[2], 'Cy']]) activity.count(chat, ids, name)
  const handle = createBot({ gemini: { judgeQuote: async () => { if (world.verdict === 'broken') throw new Error('no'); return world.verdict } }, state: { isOpen: () => true }, coins, people, activity })
  const run = async (prompt, { chatId = 'g', who = 0, targets = [], ...over } = {}) => {
    sent.length = 0
    const send = async content => { sent.push(content); return { key: { id: chatId === 'g' ? `m${prompt}` : `${chatId}${prompt}` } } }
    await handle({ chatId, weeb: false, send, request: { prompt, command: readCommand(prompt), sender: members[who], name: ['Asha', 'Bo', 'Cy'][who], targets, quotedText: '', attachments: [], ...over },
      chat: { isGroup: true, me: ['bot@lid'], group: async () => ({ people: members, isAdmin: () => false }), photoOf: async (id, options) => { photos.push([id, options]); return null } } })
    return sent.at(-1)
  }
  return { run, coins, people, world, photos, file, members, activity, clean: () => rmSync(dir, { recursive: true, force: true }) }
}

test('/marry needs a yes from the right person, only counts in its own group, and a divorce costs coins', async () => {
  const { run, coins, people, world, photos, file, members: [a, b, c], clean } = together()
  try {
    assert.equal((await run('/marry')).text, LINES.marryHow)
    assert.equal((await run('/marry @a', { targets: ['a@lid'] })).text, LINES.marrySelf)
    assert.equal((await run('/marry @bot', { tagsMe: true })).text, LINES.marryBot)
    assert.equal((await run('/marry @z', { targets: ['z@lid'] })).text, LINES.coinsNobody)
    assert.equal((await run('/divorce')).text, LINES.divorceNone)
    const asked = await run('/marry @b', { targets: ['b@lid'] })
    assert.deepEqual([asked.text, asked.mentions], [LINES.marryAsk('@b', 'Asha'), ['b@lid']])
    const id = 'm/marry @b', heart = people.readReaction('❤️')
    assert.deepEqual([heart, people.readReaction('💍'), people.readReaction('👎'), people.readReaction('😂'), people.readReaction('')], [true, true, false, null, null])
    // Not somebody else, not a laugh, not another message, not another group.
    for (const [chat, who, says, message] of [['g', c, heart, id], ['g', a, heart, id], ['g', b, null, id], ['g', b, heart, 'x'], ['h', b, heart, id]]) assert.equal(people.answer(chat, who, says, message), null)
    assert.deepEqual(answerLine(people.answer('g', b, false, id)), { text: LINES.marryNo('@b', 'Asha'), mentions: ['b@lid'] })
    assert.equal(people.answer('g', b, heart, id), null)
    // Too late counts as no answer.
    await run('/marry @b', { targets: ['b@lid'] })
    world.time += 61 * 60_000
    assert.equal(people.answer('g', b, heart, id), null)

    // Two people asked, and only the first yes in a group counts.
    await run('/propose @b', { targets: ['b@lid'], who: 2 })
    await run('/marry @b', { targets: ['b@lid'] })
    assert.equal((await run('/marry yes', { who: 1 })).text, LINES.married('@a', '@b'))
    assert.equal((await run('/marry yes', { who: 1 })).text, LINES.marryGone)
    assert.equal((await run('/marry yes', { who: 1 })).text, LINES.marryNone)
    assert.equal((await run('/marry @c', { targets: ['c@lid'] })).text, LINES.marryAlready('Bo'))
    assert.equal((await run('/marry @b', { targets: ['b@lid'], who: 2 })).text, LINES.marryTaken('@b', 'Asha'))
    assert.match((await run('/marry')).text, /married to \*Bo\* in here/)
    assert.equal(createPeople({ store: openStore(file) }).spouseOf('g', ['91@s.whatsapp.net']).name, 'Bo')
    // Another group knows nothing about it.
    assert.equal((await run('/marry', { chatId: 'h' })).text, LINES.marryHow)
    assert.equal((await run('/divorce', { chatId: 'h' })).text, LINES.divorceNone)
    assert.equal(people.spouseOf('h', a, [a, b, c]), null)
    // The card has both of their photos, big ones, in their group, and only the one photo elsewhere.
    await run('/profile')
    assert.deepEqual(photos.splice(0), [['a@lid', { isBig: true }], ['b@lid', { isBig: true }]])
    await run('/profile', { chatId: 'h' })
    assert.deepEqual(photos.splice(0), [['a@lid', { isBig: true }]])
    // Being married in one group doesn't stop a wedding in another.
    await run('/marry @c', { targets: ['c@lid'], chatId: 'h' })
    assert.equal((await run('/marry yes', { who: 2, chatId: 'h' })).text, LINES.married('@a', '@c'))
    assert.deepEqual([people.spouseOf('g', a).name, people.spouseOf('h', a).name, people.isMarried(c)], ['Bo', 'Cy', true])

    assert.equal((await run('/divorce')).text, LINES.divorcePoor(200, 100))
    coins.add('h', a, 150)
    assert.equal((await run('/divorce')).text, LINES.divorced('Bo', 200))
    assert.deepEqual([coins.balance('g', a), people.spouseOf('g', a), people.spouseOf('g', b), people.spouseOf('h', a).name], [50, null, null, 'Cy'])
  } finally { clean() }
})

test('/shop sells looks once, beads every time, and only takes coins for what it hands over', async () => {
  const { run, coins, people, world, members: [a], clean } = together()
  try {
    const { image, caption } = await run('/shop')
    assert.equal((await sharp(image).metadata()).format, 'jpeg')
    for (const [index, { name, price }] of ITEMS.entries()) assert.ok(caption.includes(`*${index + 1}.* ${name} *${price}*`), name)
    assert.equal((await run('/shop 1')).text, LINES.shopPoor('lilac felt', 500, 100))
    for (const wish of ['0', '10', '-1', '1.5', 'banana', 'constructor']) assert.equal((await run(`/shop ${wish}`)).text, LINES.shopNo, wish)
    coins.add('g', a, 1900)
    assert.equal((await run('/shop 1')).text, LINES.shopBought('lilac felt', 500, 1500))
    assert.equal((await run('/shop pink tape', { chatId: 'h' })).text, LINES.shopBought('pink tape', 150, 1350))
    assert.equal((await run('/shop 1')).text, LINES.shopOn('lilac felt'))
    assert.match((await run('/shop')).caption, /1\.\* lilac felt ✅[\s\S]*6\.\* pink tape ✅/)
    for (const wish of ['9', '9 a b', '9 waytoolongword', '9 नाम', '9 🔥', 'beads <b>']) assert.equal((await run(`/shop ${wish}`)).text, LINES.beadsHow(8), wish)
    world.verdict = 'hate'
    assert.equal((await run('/shop 9 nope')).text, LINES.beadsNo)
    world.verdict = 'broken'
    assert.equal((await run('/shop 9 nope')).text, LINES.beadsUnsure)
    assert.equal(coins.balance('g', a), 1350)
    world.verdict = 'ok'
    assert.equal((await run('/shop 9 asha')).text, LINES.shopBought('your word in beads', 300, 1050))
    assert.equal((await run('/shop beads ash')).text, LINES.shopBought('your word in beads', 300, 750))
    assert.deepEqual(people.lookOf(a), { cloth: 'lilac', tape: 'pink', beads: 'ASH' })
    assert.equal((await sharp((await run('/profile')).image).metadata()).height, 1920)
    assert.equal((await run('/shop reset')).text, LINES.shopReset)
    assert.deepEqual(people.lookOf(a), {})
    assert.equal((await run('/shop 1')).text, LINES.shopOn('lilac felt'))
    // Everything for sale can really be drawn.
    const plainCard = await renderProfileCard({ name: 'A' })
    for (const { look, name } of ITEMS) if (look) assert.ok(!(await renderProfileCard({ name: 'A', ...look })).equals(plainCard), name)
  } finally { clean() }
})

test('/zoom shows 20 pokemon from up close, zooms out twice, and pays the best', async () => {
  const { coins, activity, clean } = together(), timers = [], sent = []
  try {
    const art = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="475" height="475"><circle cx="240" cy="250" r="150" fill="#e33"/><circle cx="260" cy="230" r="40" fill="#fff"/></svg>')).png().toBuffer()
    const shots = await makeCloseUps(art)
    assert.deepEqual(await Promise.all(shots.map(async shot => { const { width, height, format } = await sharp(shot).metadata(); return [width, height, format] })), Array(3).fill([420, 420, 'jpeg']))
    // The first look is at the pokemon itself, not at the empty space around it.
    const { channels: [red, green, blue] } = await sharp(shots[0]).stats()
    assert.ok(red.mean > 200 && green.mean < 225 && blue.mean < 200)

    const pokeZoom = createPokeZoom({ pick: list => list[0], later: (act, ms) => { timers.push({ act, ms }); return {} }, fetchArt: async () => art, closeUps: async () => ['one', 'two', 'three'], reveal: async () => 'all' })
    const marks = [], send = async content => { sent.push(content); return { key: { id: `m${sent.length}` } } }
    const play = args => playCommands({ request: { sender: ['a@lid'], targets: [] }, args, chatId: 'g', send, say: text => send({ text }), chat: { isGroup: true, group: async () => ({ people: [['a@lid']], isAdmin: () => false }) }, activity, coins, pokeZoom, mark: (chat, ids, name, what) => marks.push(what) })
    await play('').zoom()
    assert.equal(sent[0].text, LINES.zoomRace.lobby(20, [120, 70, 40]))
    pokeZoom.race.reacted('g', ['a@lid'], 'Asha', 'm1', '🔥')
    // The message people react to is changed on the spot, for joining and for leaving. A second emoji changes nothing.
    pokeZoom.race.reacted('g', ['b@lid'], 'Bo', 'm1', '👍')
    pokeZoom.race.reacted('g', ['b@lid'], 'Bo', 'm1', '❤️')
    pokeZoom.race.reacted('g', ['b@lid'], 'Bo', 'm1', '')
    const lobby = LINES.zoomRace.lobby(20, [120, 70, 40]), edit = { id: 'm1' }
    assert.deepEqual(sent.splice(1), [['Asha'], ['Asha', 'Bo'], ['Asha']].map(names => ({ text: LINES.raceIn(lobby, names), edit })))
    await timers.shift().act()
    await timers.shift().act()
    assert.deepEqual([sent.at(-1), timers.map(({ ms }) => ms)], [{ image: 'one', caption: LINES.zoomRace.round(1, 20) }, [7000, 14_000, 22_000]])
    for (const { act } of timers.splice(0)) await act()
    assert.deepEqual(sent.slice(-3).map(({ image, caption }) => [image, caption]), [['two', LINES.zoomRace.wider(1, 20, 0)], ['three', LINES.zoomRace.wider(1, 20, 1)], ['all', LINES.pokeRace.late('Bulbasaur', 1, 20)]])
    assert.ok(pokeZoom.isOn('g') && runningGame({ pokeZoom }, 'g') === 'zoom')
    for (let round = 2; round <= 20; round++) {
      for (const { act } of timers.splice(0)) await act()
      const { image, caption } = playPokeGuess({ pokeGuess: pokeZoom, chatId: 'g', sender: ['a@lid'], name: 'Asha', text: pokeZoom.race.current('g').name })
      assert.deepEqual([image, caption.endsWith(`[${round}/20]`)], ['all', true])
    }
    for (const { act } of timers.splice(0)) await act()
    assert.match(sent.at(-1).text, /ZOOM, OVER[\s\S]*Asha: \*19\* \(\+120/)
    assert.deepEqual([marks, coins.balance('g', ['a@lid']), pokeZoom.isOn('g')], [['zoomWins', 'played:zoom', 'won:zoom'], 220, false])
  } finally { clean() }
})

test('/math makes sums that are right, and the first right answer scores', async () => {
  for (let round = 0; round < 10; round++) for (let n = 0; n < 200; n++) {
    const { question, answer } = sum(round)
    assert.equal(Function(`return ${question.replace(/×/g, '*').replace(/−/g, '-')}`)(), answer, question)
    assert.ok(answer >= 0, question)
  }
  let timers = []
  const math = createMath({ random: () => 0, later: (act, ms) => { timers.push({ act, ms }); return {} } })
  const tick = async () => { const due = timers; timers = []; for (const { act } of due) await act() }
  const sent = [], note = name => (...about) => { sent.push([name, ...about]) }
  await math.race.start('g', { rounds: 2, on: { open: () => ({ key: { id: 'm1' } }), joined: note('joined'), empty: note('empty'), begin: note('begin'), round: note('round'), late: note('late'), done: note('done'), broken: note('broken') } })
  math.race.reacted('g', ['a@lid'], 'A', 'm1', '🔥')
  await tick(); await tick()
  assert.equal(sent.at(-1)[1].question, '12 − 12')
  assert.equal(math.isGuess('g', 'no idea'), false)
  assert.equal(math.isGuess('g', ' = 0 '), true)
  assert.equal(math.asksForHelp('g', 'what is 12 - 12'), true)
  assert.equal(math.asksForHelp('g', 'you are slow'), false)
  assert.equal(math.isSpoiled('g', 'obviously 0'), true)
  assert.equal(math.isSpoiled('g', 'like 100 maybe'), false)
  assert.equal(math.guess('g', ['x@lid'], '0'), null)
  assert.equal(math.guess('g', ['a@lid'], '5'), null)
  assert.equal(math.guess('g', ['a@lid'], '0').score, 1)
})

test('/bday reads days the way people write them, and counts to the next one', () => {
  for (const said of ['14 march', 'March 14th', '14/3', '14-03-2004', '14th of mar']) assert.equal(readDay(said), '03-14', said)
  for (const said of ['31 april', '14', 'march', '0/1', '12 marchh', 'tomorrow']) assert.equal(readDay(said), null, said)
  const now = new Date(2027, 1, 28, 12).getTime()
  assert.equal(daysUntil('02-28', now), 0)
  // Born on the 29th: the 28th, in a year without one.
  assert.equal(daysUntil('02-29', now), 0)
  assert.equal(daysUntil('03-01', now), 1)
  assert.equal(daysUntil('02-27', now), 364)
})

test('/bday saves a birthday, lists the next ones, and wishes only once', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'wa-bd-'))
  try {
    const people = createPeople({ store: openStore(path.join(dir, 'people.json')) }), sent = [], now = new Date(2027, 2, 14, 10).getTime()
    const members = [['a@lid'], ['b@lid']]
    const command = (args, sender = 'a@lid', targets = []) => birthdayCommands({
      request: { sender: [sender], targets, name: 'Asha' }, args, chatId: 'g', say: async text => { sent.push(text) }, send: async ({ text }) => { sent.push(text) },
      chat: { isGroup: true, group: async () => ({ people: members, isAdmin: () => false }) }, activity: { nameOf: () => '' }, people, now: () => now
    }).bday()
    await command('14 march')
    assert.equal(sent.at(-1), LINES.bdaySet('your', '14 march'))
    await command('@b 1 jan', 'a@lid', ['b@lid'])
    assert.equal(sent.at(-1), LINES.adminsOnly)
    await command('')
    assert.match(sent.at(-1), /Asha: \*14 march\* \(today\)/)
    assert.deepEqual(dueIn({ chat: 'g', members, people, now }), [['a@lid']])
    people.setWished('g', ['a@lid'], 2027)
    assert.deepEqual(dueIn({ chat: 'g', members, people, now }), [])
    const message = await wish({ ids: ['a@lid'], name: 'Asha', draw: async () => Buffer.from('x') })
    assert.deepEqual([message.caption, message.mentions], [LINES.bdayWish('@a'), ['a@lid']])
    await command('off')
    assert.equal(people.birthdayOf(['a@lid']), null)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('/strip turns the last photos into one picture, and leaves them for a /pdf', async () => {
  const photo = await makeNoiseImage(600, 800), photos = createPhotos(), sent = []
  const handle = createBot({ gemini: {}, state: { isOpen: () => true }, photos })
  const run = async () => { sent.length = 0; await handle({ chatId: 's', chat: { isGroup: true }, request: { prompt: '/strip', command: readCommand('/strip'), isOwner: true, sender: ['a@lid'], quotedText: '', attachments: [] }, send: async content => { sent.push(content) }, download: async ({ data }) => data }); return sent[0] }
  assert.equal((await run()).text, LINES.stripHow)
  for (let n = 0; n < 6; n++) photos.add('s', 'a@lid', { kind: 'image', data: photo, bytes: photo.length }, `p${n}`)
  const { width, height } = await sharp((await run()).image).metadata()
  assert.deepEqual([width, height], [1080, 1440])
  assert.equal(photos.of('s', 'a@lid').length, 6)
})

test('/give moves only spare coins, /stats counts from now on, and /shame only boos', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'wa-gv-'))
  try {
    const coins = createCoins(path.join(dir, 'coins.json')), stones = createStones({ store: openStore(path.join(dir, 'stones.json')) })
    const sent = [], people = [['a@lid'], ['b@lid']]
    const command = (args = '', targets = []) => playCommands({
      request: { sender: ['a@lid'], targets, name: 'Asha' }, args, chatId: 'g', say: async text => { sent.push(text) }, send: async ({ text }) => { sent.push(text) },
      chat: { isGroup: true, group: async () => ({ people, isAdmin: () => false }) }, activity: { nameOf: () => '' }, coins, stones, mark: (...about) => stones.mark(...about), random: () => 99
    })
    await command().stats()
    assert.equal(sent.at(-1), LINES.sheetEmpty('Asha'))
    await command('@b 1', ['b@lid']).give()
    assert.equal(sent.at(-1), LINES.givePoor(0, 100))
    coins.add('g', ['a@lid'], 900)
    await command('@b 300', ['b@lid']).give()
    assert.deepEqual([coins.balance('g', ['a@lid']), coins.balance('g', ['b@lid'])], [700, 400])
    await command('@b 201', ['b@lid']).give()
    assert.equal(sent.at(-1), LINES.giveMax(500, 200))
    await command('@a 5', ['a@lid']).give()
    assert.equal(sent.at(-1), LINES.giveSelf)
    await command('50 up').bet()
    await command().stats()
    assert.equal(sent.at(-1), '*GAME STATS*: Asha\nbets: *0 won, 1 lost*')
    await command().shame()
    assert.match(sent.at(-1), /^(?:🍅|🥚|🩴|🎂) [^\n]*@a[^\n]*$/u)
    // Passes the target id to chat.draw (like /wanted) so their DP is used when available.
    const drawn = []
    const withDraw = playCommands({
      request: { sender: ['a@lid'], targets: ['b@lid'], name: 'Asha' }, args: '@b', chatId: 'g', say: async text => { sent.push(text) }, send: async content => { sent.push(content) },
      chat: { isGroup: true, group: async () => ({ people, isAdmin: () => false }), draw: async data => { drawn.push(data); return Buffer.from('img') } }, activity: { nameOf: () => 'Bo' }, coins, stones, mark: (...about) => stones.mark(...about), random: () => 0
    })
    await withDraw.shame()
    assert.deepEqual(drawn[0].ids, ['b@lid'])
    const { renderShame } = await import('../src/board.js')
    const dp = await sharp({ create: { width: 200, height: 200, channels: 3, background: '#00ff88' } }).jpeg().toBuffer()
    const [withDp, withoutDp] = await Promise.all([renderShame({ name: 'Bo', seed: 'b@lid', thrown: 'tomatoes', avatar: dp }), renderShame({ name: 'Bo', seed: 'b@lid', thrown: 'tomatoes' })])
    assert.ok(!withDp.equals(withoutDp))
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('/paper prints the day: top chatter, who won what and the last photo', async () => {
  let now = new Date(2026, 11, 28, 12).getTime()
  const activity = createActivity({ file: path.join(mkdtempSync(path.join(tmpdir(), 'paper-')), 'activity.json'), now: () => now })
  const people = [['1@lid'], ['2@lid']]
  activity.count('g', people[0], 'Sam')
  activity.won('g', people[0], 'Sam', 'flag')
  now += 86_400_000
  assert.deepEqual(activity.today('g', people), { talkers: [], wins: [] })
  for (let i = 0; i < 3; i++) activity.count('g', people[1], 'Alex')
  activity.count('g', people[0], 'Sam')
  activity.won('g', people[1], 'Alex', 'math')
  activity.won('g', people[1], 'Alex', 'math')
  const { talkers, wins } = activity.today('g', people)
  assert.deepEqual(talkers.map(({ count }) => count), [3, 1])
  assert.deepEqual(wins, [{ id: '2@lid', game: 'math', times: 2 }])

  const photos = createPhotos()
  assert.equal(photos.latest('g'), null)
  photos.add('g', 'a', 'first', 'm1')
  photos.add('other', 'a', 'elsewhere', 'm2')
  assert.equal(photos.latest('g'), 'first')

  const won = []
  const stones = createStones({ store: openStore(path.join(mkdtempSync(path.join(tmpdir(), 'paper-')), 'stones.json')), won: (chat, ids, name, game) => won.push(game) })
  stones.mark('g', ['1@lid'], 'Sam', 'closestWins')
  stones.mark('g', ['1@lid'], 'Sam', 'messages')
  assert.deepEqual(won, ['closest'])

  const photo = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#888' } }).png().toBuffer()
  const card = { date: 'Monday 28 December 2026', headline: 'experts baffled by a very long name indeed yes', talkers: [{ name: 'Alex', value: 3 }], wins: [], total: 4 }
  for (const extra of [{ photo }, { avatar: photo }, {}]) assert.equal((await sharp(await renderPaper({ ...card, ...extra })).metadata()).width, 1080)
})

test('a marriage from before groups counted shows wherever both of them are, and a divorce ends it everywhere', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'wa-old-marriage-')), file = path.join(dir, 'people.json')
  try {
    writeFileSync(file, JSON.stringify({ everyone: [
      { ids: ['a@lid'], name: 'Asha', owned: [], look: {}, spouse: { ids: ['b@lid'], name: 'Bo', since: 1 } },
      { ids: ['b@lid'], name: 'Bo', owned: [], look: {}, spouse: { ids: ['a@lid'], name: 'Asha', since: 1 } }
    ] }))
    const people = createPeople({ store: openStore(file) })
    assert.equal(people.spouseOf('g', ['a@lid'], [['a@lid'], ['b@lid']]).name, 'Bo')
    assert.equal(people.spouseOf('h', ['a@lid'], [['a@lid'], ['c@lid']]), null)
    assert.equal(people.isMarried(['b@lid']), true)
    people.divorce('g', ['a@lid'], [['a@lid'], ['b@lid']])
    assert.deepEqual([people.isMarried(['a@lid']), people.isMarried(['b@lid'])], [false, false])
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('/help finds commands, starts with the most used, and has room for the rest', () => {
  // One command, its shortcut, and the commands that talk about it.
  const sticker = help(false, 'sticker')
  assert.match(sticker, /^\*\/STICKER\*\n`\/sticker` reply/)
  assert.match(sticker, /`\/steal`[\s\S]*`\/image`[\s\S]*> more like it: `\/help media`/)
  assert.equal(help(false, 's'), sticker)
  assert.match(help(false, 'pdf'), /`\/pdf` your recent[\s\S]*`\/rename/)
  // A plain word searches every page.
  const photo = help(false, 'photo')
  assert.match(photo, /🔎 PHOTO[\s\S]*`\/ocr`[\s\S]*`\/sticker`/)
  assert.ok(photo.split('\n').length <= 10)
  // Owner commands stay private.
  assert.doesNotMatch(help(false, 'register'), /`\/register/)
  assert.match(help(true, 'register'), /`\/register` turns me on/)
  // The menu starts with what people really use, and skips commands about the bot.
  const menu = help(false, '', { counts: { help: 99, ping: 50, flag: 34, bet: 23, daily: 22 } })
  assert.match(menu, /most used:\n`\/flag` [^\n]*\n`\/bet 50 up` [^\n]*\n`\/daily` /)
  assert.doesNotMatch(menu.split('\n\n')[0], /\/ping|\/help /)
  assert.equal(menu.split('\n\n')[0].split('\n').length, 8)
  assert.match(help(false, ''), /most used:\n`\/sticker`/)
  // Coins have their own page, and the rarely used ones moved to /help more.
  assert.doesNotMatch(help(false, 'games'), /\/daily|\/bet/)
  assert.match(help(false, 'more'), /\/ping[\s\S]*/)
  assert.doesNotMatch(help(false, 'fun'), /\/ping|\/info/)
  assert.match(help(false, 'all'), /COINS & LEADERBOARDS[\s\S]*MORE/)
  // "/help group" is the group admin page now, and "help pdf" without a slash opens help.
  assert.match(help(false, 'group'), /GROUP ADMINS/)
  assert.ok(isHelpTopic('pdf'))
  assert.ok(!isHelpTopic('me'))
  for (const line of help(true, 'all').split('\n')) assert.ok(line.replace(/[`*]/g, '').length <= 48, line)
})

test('the ai gets the commands only when someone asks how to do something', () => {
  for (const text of ['how do i make a sticker', 'pdf kaise banau', 'what can you do', 'any commands for music?']) assert.ok(asksHowTo(text), text)
  for (const text of ['lol', 'you are so mid', 'how was your day']) assert.ok(!asksHowTo(text), text)
  assert.match(systemPrompt('english', { howTo: true }), /Your commands:\n[\s\S]*\/sticker reply to a photo or video/)
  assert.doesNotMatch(systemPrompt('english'), /Your commands:/)
})

test('with ai chat off, tagging the bot still gets an answer, but other chatting does not', async () => {
  const asked = [], sent = []
  const handle = createBot({ gemini: { chat: async ({ text }) => { asked.push(text); return 'still here' }, isForBot: async () => true }, state: { isAiOn: () => false, isOpen: () => true } })
  const say = (prompt, more) => handle({ chatId: 'g@g.us', chat: { isGroup: true }, request: { prompt, command: null, sender: ['a@lid'], quotedText: '', attachments: [], ...more }, send: async ({ text }) => { sent.push(text) } })
  await say('whats the capital of peru', { addressed: true, mentioned: true })
  assert.deepEqual(sent, ['still here'])
  // A reply to the bot without a tag stays quiet.
  await say('lol no', { addressed: false, quotedText: 'still here', quotedName: 'your own' })
  assert.deepEqual(sent, ['still here'])
  assert.equal(asked.length, 1)
})
