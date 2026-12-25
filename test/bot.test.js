import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { isAnimatedWebp } from 'baileys'
import sharp from 'sharp'
import { readStickerSound } from '../node_modules/baileys/lib/Utils/sticker-sound.js'
import { runAdmin } from '../src/admin.js'
import { createBot } from '../src/bot.js'
import { createGemini } from '../src/gemini.js'
import { videoUrl } from '../src/reels.js'
import { downloadSound } from '../src/sounds.js'
import { createState } from '../src/state.js'

const dir = mkdtempSync(path.join(tmpdir(), 'bot-test-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const make = (name, args) => {
  const file = path.join(dir, name)
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...args, file])
  return readFileSync(file)
}
const photo = await sharp({ create: { width: 900, height: 600, channels: 3, background: '#2a9d8f' } }).jpeg().toBuffer()
const video = make('v.mp4', ['-f', 'lavfi', '-i', 'testsrc2=s=640x360:d=8', '-f', 'lavfi', '-i', 'sine=d=8', '-c:v', 'libx264', '-pix_fmt', 'yuv420p'])
const longVoice = make('a.ogg', ['-f', 'lavfi', '-i', 'sine=d=40', '-c:a', 'libopus'])
const wav = make('a.wav', ['-f', 'lavfi', '-i', 'sine=d=2:r=24000'])

/** A Gemini stand-in that calls one tool, then answers if it failed. */
function setup(args, name = 'make_sticker') {
  const requests = []
  const client = { interactions: { create: async request => {
    requests.push(request)
    if (request.response_format?.type === 'audio') return { steps: [], output_audio: { data: wav.toString('base64') } }
    const answered = request.input.at(-1).type === 'function_result'
    return answered
      ? { steps: [{ type: 'model_output', content: [{ type: 'text', text: 'Send a picture' }] }], output_text: 'Send a picture' }
      : { steps: [{ type: 'function_call', id: '1', name, arguments: args }] }
  } } }
  const sent = []
  const handle = createBot({ gemini: createGemini(client), state: createState(path.join(dir, `${Math.random()}.json`)) })
  const ask = (attachments, prompt = 'make it a sticker') => handle({
    chatId: 'g', request: { prompt, isOwner: true, quotedText: '', attachments },
    send: async content => { sent.push(content) }, download: async a => a.data
  })
  return { ask, sent, requests }
}
const file = (kind, data, mimetype = '') => ({ kind, data, mimetype, bytes: data.length })

test('photo becomes a 512x512 sticker, with no extra text', async () => {
  const { ask, sent } = setup({ source: 'attached', sound: 'none' })
  await ask([file('image', photo)])
  assert.equal(sent.length, 1)
  const { width, height, format, hasAlpha } = await sharp(sent[0].sticker).metadata()
  assert.deepEqual([width, height, format, hasAlpha], [512, 512, 'webp', true])
  assert.ok(sent[0].sticker.length <= 100_000)
  assert.equal(sent[0].sound, undefined)
})
test('a long voice note is cut to the 10 second limit, with nothing WhatsApp rejects', async () => {
  const { ask, sent } = setup({ source: 'attached', sound: 'attached' })
  await ask([file('image', photo), file('audio', longVoice, 'audio/ogg; codecs=opus')])
  const { seconds } = await readStickerSound(sent[0].sound)
  assert.equal(seconds, 10)
  const probe = path.join(dir, 'probe.ogg')
  writeFileSync(probe, sent[0].sound)
  const packets = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', probe]).toString().trim().split('\n').map(parseFloat)
  assert.ok(Math.abs(packets[0]) < 0.01, `starts at ${packets[0]}`)
  assert.ok(packets.every((time, index) => index === 0 || time - packets[index - 1] < 0.021), 'has gaps')
  assert.ok(sent[0].sound.length <= 256_000)
})
test('video becomes an animated sticker with caption and its own sound', async () => {
  const { ask, sent } = setup({ source: 'attached', sound: 'attached', caption: 'LOL' })
  await ask([file('video', video, 'video/mp4')])
  assert.ok(isAnimatedWebp(sent[0].sticker))
  assert.ok(sent[0].sticker.length <= 500_000, `${sent[0].sticker.length}`)
  await readStickerSound(sent[0].sound)
})
test('without a picture the model is told, and no sticker is sent', async () => {
  const { ask, sent, requests } = setup({ source: 'attached', sound: 'none' })
  await ask([])
  assert.deepEqual(sent, [{ text: 'Send a picture' }])
  assert.match(requests.at(-1).input.at(-1).result[0].text, /no picture/)
})
test('history drops media but keeps the tool steps', async () => {
  const { ask, requests } = setup({ source: 'attached', sound: 'none' })
  await ask([file('image', photo)])
  await ask([file('image', photo)])
  assert.deepEqual(requests.at(-1).input[0].content.map(part => part.type), ['text'])
  assert.equal(requests.at(-1).input[2].type, 'function_result')
})
test('a playlist disguised as a video is refused', async () => {
  const secret = path.join(dir, 'a.wav')
  writeFileSync(path.join(dir, 'x'), '')
  const { ask, sent } = setup({ source: 'attached', sound: 'none' })
  await ask([file('video', Buffer.from(`#EXTM3U\n#EXT-X-TARGETDURATION:5\n#EXTINF:5,\nfile://${secret}\n#EXT-X-ENDLIST\n`))])
  assert.ok(sent.every(content => !content.sticker))
})
test('an overloaded model is skipped, a rejected request is not retried', async () => {
  const tried = []
  const gemini = status => createGemini({ interactions: { create: async ({ model }) => {
    tried.push(model)
    if (tried.length === 1) throw Object.assign(new Error('x'), { status })
    return { steps: [], output_text: 'ok' }
  } } })
  const args = { chatId: 'g', text: 'hi', media: [], runTool: () => '' }
  assert.equal(await gemini(503).chat(args), 'ok')
  assert.equal(new Set(tried).size, 2)
  tried.length = 0
  await assert.rejects(gemini(400).chat(args))
  assert.equal(tried.length, 1)
})
test('a sticker can be asked for one message after the picture', async () => {
  const { ask, sent } = setup({ source: 'attached', sound: 'none' })
  await ask([file('image', photo)], 'look')
  await ask([], 'make it a sticker')
  assert.equal(sent.filter(content => content.sticker).length, 2)
})
test('register, list and unregister, remembered after a restart', async () => {
  const store = path.join(dir, 'users.json')
  const sent = []
  const admin = (name, targets = [], number = '') => runAdmin({
    request: { admin: name, targets, number }, state: createState(store), send: async content => { sent.push(content.text) },
    resolve: async jid => jid.endsWith('@lid') ? [jid, '919876543210@s.whatsapp.net'] : [jid, '555@lid'],
    findNumber: async digits => digits === '919876543210' ? `${digits}@s.whatsapp.net` : null
  })
  await admin('register', ['555@lid'])
  await admin('register', [], '919876543210')
  assert.equal(createState(store).users().length, 1)
  assert.ok(createState(store).isRegistered(['555@lid']) && createState(store).isRegistered(['919876543210@s.whatsapp.net']))
  await admin('registered')
  assert.match(sent.at(-1), /@919876543210/)
  await admin('unregister', [], '919876543210')
  assert.equal(createState(store).isRegistered(['555@lid']), false)
  await admin('register', [], '123')
  assert.match(sent.at(-1), /country code/)
})
test('a found song goes on the sticker, trimmed as asked', async () => {
  const sent = []
  const steps = [
    { name: 'find_sound', arguments: { query: 'song' } },
    { name: 'make_sticker', arguments: { source: 'attached', sound: 'found', sound_id: 'sound2', sound_start: 3, sound_seconds: 5 } }
  ]
  const client = { interactions: { create: async () => ({ steps: [{ type: 'function_call', id: '1', ...steps.shift() }] }) } }
  const fetched = []
  const handle = createBot({
    gemini: createGemini(client), state: createState(path.join(dir, 'song.json')),
    search: async () => [{ kind: 'song', title: 'Remix', url: 'a' }, { kind: 'song', title: 'Original', url: 'b' }],
    fetchSound: async found => { fetched.push(found.url); return longVoice }
  })
  await handle({
    chatId: 'g', request: { prompt: 'add song', isOwner: true, quotedText: '', attachments: [file('image', photo)] },
    send: async content => { sent.push(content) }, download: async a => a.data
  })
  assert.deepEqual(fetched, ['b'])
  assert.equal(sent.length, 1)
  const { seconds } = await readStickerSound(sent[0].sound)
  assert.ok(seconds >= 5 && seconds <= 6, `${seconds}`)
})
test('sounds are only downloaded from the known sites', async () => {
  for (const url of ['http://www.myinstants.com/a.mp3', 'https://evil.example/a.mp3', 'https://itunes.apple.com.evil.example/a', 'file:///etc/passwd']) {
    await assert.rejects(downloadSound({ url }), /unknown site/)
  }
})
test('groups are registered, listed, and closed again when unregistered', async () => {
  const state = createState(path.join(dir, 'groups.json'))
  const sent = []
  const admin = (name, wholeGroup) => runAdmin({
    request: { admin: name, targets: [], number: '', wholeGroup }, group: { jid: '1@g.us', name: 'The Boys' },
    state, send: async content => { sent.push(content.text) }
  })
  assert.equal(state.isGroupOn('1@g.us'), false)
  await admin('register', true)
  state.setOpen('1@g.us', true)
  await admin('registered', false)
  assert.match(sent.at(-1), /The Boys/)
  await admin('unregister', true)
  assert.deepEqual([state.isGroupOn('1@g.us'), state.isOpen('1@g.us'), state.isGroupOn('2@g.us')], [false, false, false])
})
test('only public https video links are accepted', () => {
  assert.equal(videoUrl('https://www.instagram.com/reel/Chunk8-jurw/'), 'https://www.instagram.com/reel/Chunk8-jurw/')
  assert.equal(videoUrl('https://youtube.com/shorts/abc123'), 'https://youtube.com/shorts/abc123')
  for (const bad of ['http://youtube.com/shorts/a', 'https://localhost:8080/x', 'https://192.168.1.5/x', 'https://127.0.0.1/x', 'https://user:pw@youtube.com/x', 'file:///etc/passwd', 'ftp://a.com/x', 'not a link', undefined]) {
    assert.throws(() => videoUrl(bad), /not a public video link/, String(bad))
  }
})
test('a group keeps its language, and old groups default to english', async () => {
  const state = createState(path.join(dir, 'lang.json'))
  state.addGroup('1@g.us', 'Core team', 'hinglish')
  state.addGroup('2@g.us', 'Old group')
  assert.equal(state.languageOf('1@g.us'), 'hinglish')
  assert.equal(state.languageOf('2@g.us'), 'english')
  assert.equal(state.languageOf('3@g.us'), 'english')
})
test('/help is answered in any chat', async () => {
  const { ask, sent } = setup({ source: 'attached', sound: 'none' })
  await ask([], '/help')
  assert.match(sent[0].text, /what i do/)
})
test('only the last 4 exchanges are sent back to Gemini', async () => {
  const seen = []
  const gemini = createGemini({ interactions: { create: async request => { seen.push(request.input.length); return { steps: [], output_text: 'ok' } } } })
  for (let i = 0; i < 6; i++) await gemini.chat({ chatId: 'cap', media: [], text: `m${i}`, runTool: () => '' })
  assert.ok(seen.at(-1) <= 4 * 2 + 1, `sent ${seen.at(-1)} items`)
})
test('a slow model is overtaken by the next one', async () => {
  const gemini = createGemini({ interactions: { create: ({ model }) => new Promise(resolve =>
    setTimeout(resolve, model === 'gemini-3.5-flash-lite' ? 400 : 5, { steps: [], output_text: model })) } }, 30)
  assert.equal(await gemini.chat({ chatId: 'slow', media: [], text: 'hi', runTool: () => '' }), 'gemini-3.1-flash-lite')
})
test('a fast model is asked alone, and all models failing is reported once', async () => {
  let calls = 0
  const create = async () => { calls++; return { steps: [], output_text: 'ok' } }
  await createGemini({ interactions: { create } }, 20).chat({ chatId: 'f', media: [], text: 'hi', runTool: () => '' })
  await new Promise(resolve => setTimeout(resolve, 60))
  assert.equal(calls, 1)
  const broken = createGemini({ interactions: { create: async () => { throw Object.assign(new Error('busy'), { status: 429 }) } } }, 20)
  await assert.rejects(broken.chat({ chatId: 'b', media: [], text: 'hi', runTool: () => '' }), /busy/)
})
