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
test('photo with spoken sound passes the WhatsApp sound checks', async () => {
  const { ask, sent } = setup({ source: 'attached', sound: 'speech', speech_text: 'hello bro' })
  await ask([file('image', photo)])
  assert.equal((await readStickerSound(sent[0].sound)).mimetype, 'audio/ogg; codecs=opus')
})
test('a long voice note is cut to the 30 second limit', async () => {
  const { ask, sent } = setup({ source: 'attached', sound: 'attached' })
  await ask([file('image', photo), file('audio', longVoice, 'audio/ogg; codecs=opus')])
  const { seconds } = await readStickerSound(sent[0].sound)
  assert.ok(seconds >= 29 && seconds <= 30, `${seconds}`)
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
test('voice notes and commands', async () => {
  const { ask, sent } = setup({ text: 'hi' }, 'send_voice_note')
  await ask([], 'say hi')
  assert.equal(sent[0].ptt, true)
  await ask([], 'everyone on')
  assert.match(sent[1].text, /everyone here/)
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
