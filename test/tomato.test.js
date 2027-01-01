import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import sharp from 'sharp'
import { laneOf, readCommand } from '../src/commands.js'
import { withEffect } from '../src/effects.js'
import { encode } from '../src/media.js'
import { playCommands } from '../src/play.js'
import { renderTomatoes } from '../src/tomato.js'
import { LINES } from '../src/voice.js'

const dir = mkdtempSync(path.join(tmpdir(), 'tomato-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const webp = await sharp({ create: { width: 512, height: 512, channels: 4, background: '#f00' } }).webp().toBuffer()

// As busy as a photo can be, so the size says something.
const avatar = await sharp({ create: { width: 640, height: 640, channels: 3, background: '#00a0ff', noise: { type: 'gaussian', mean: 120, sigma: 30 } } }).jpeg().toBuffer()

/** Runs one command in a group of two, and gives what was sent and what was drawn. */
async function play(command, args, { draw, ...request } = {}) {
  const sent = [], drawn = []
  await playCommands({
    request: { sender: ['a@lid'], targets: [], name: 'Asha', ...request }, args, chatId: 'g', say: async text => { sent.push({ text }) }, send: async content => { sent.push(content) },
    chat: {
      isGroup: true, group: async () => ({ people: [['a@lid'], ['b@lid', '919876543210@s.whatsapp.net']], isAdmin: () => false }),
      draw: draw ?? (async data => { drawn.push(data); return data.isSticker ? { sticker: webp } : { video: Buffer.from('mp4'), gifPlayback: true } })
    },
    activity: { nameOf: (_, ids) => ids.includes('b@lid') ? 'Bo' : '' }, random: () => 0
  })[command]()
  return { sent, drawn }
}

test('/tomato sends a sticker of as many as asked on whoever is meant, and never more than 9', async () => {
  assert.equal(readCommand('/tomato 3 @b')?.name, 'tomato')
  assert.deepEqual([laneOf('tomato'), laneOf('shame')], ['talk', 'talk'])
  const at = { targets: ['b@lid'] }
  for (const [args, count] of [['3 @b', 3], ['@b 5', 5], ['@b', 1], ['9 @b', 9], ['50 @b', 9], ['@919876543210', 1], ['@919876543210 4', 4]]) {
    const { sent, drawn: [data] } = await play('tomato', args, at)
    assert.deepEqual([data.kind, data.ids, data.names, data.count, data.isSticker], ['tomato', ['b@lid'], ['Bo'], count, true], args)
    assert.deepEqual(sent.map(message => Object.keys(message)), [['sticker']])
  }
  // A reply means whoever wrote that.
  assert.equal((await play('tomato', '2', { quotedKey: { fromMe: false }, quotedAuthor: ['b@lid'] })).drawn[0].names[0], 'Bo')
  for (const args of ['', '3']) assert.deepEqual((await play('tomato', args)).sent, [{ text: LINES.tomatoHow }])
  assert.deepEqual((await play('tomato', '0 @b', at)).sent, [{ text: LINES.tomatoHow }])
  assert.deepEqual((await play('tomato', '3', { tagsMe: true })).sent, [{ text: LINES.shameMe }])
  assert.deepEqual((await play('tomato', '3 @x', { targets: ['x@lid'] })).sent, [{ text: LINES.coinsNobody }])
  assert.deepEqual((await play('tomato', '2 @b', { ...at, draw: async () => { throw new Error('no') } })).sent, [{ text: '🍅🍅 @b', mentions: ['b@lid'] }])
})

test('/shame sends the tomatoes as a GIF, and its words alone when nothing can be drawn', async () => {
  const { sent: [message], drawn: [data] } = await play('shame', '@b', { targets: ['b@lid'] })
  assert.deepEqual([data.kind, data.names, data.title, message.gifPlayback, message.mentions], ['tomato', ['Bo'], 'wall of shame', true, ['b@lid']])
  assert.ok(message.video && !message.image && message.caption.startsWith('🍅 ') && message.caption.includes('@b'))
  assert.deepEqual((await play('shame', '')).drawn[0].names, ['Asha'])
  const { sent: [plain] } = await play('shame', '@b', { targets: ['b@lid'], draw: async () => { throw new Error('no') } })
  assert.ok(plain.text.startsWith('🍅 ') && !plain.video)
})

/** How much of a picture is tomato. */
const red = (data, channels) => { let count = 0; for (let at = 0; at < data.length; at += channels) if (data[at] > 180 && data[at + 1] < 90 && data[at + 2] < 80) count++; return count }

test('the sticker starts with a clean photo, ends with every tomato on it, and is one WhatsApp takes', async () => {
  const ends = []
  for (const count of [1, 9]) {
    const { sticker } = await renderTomatoes({ name: 'Bo', seed: 'b', count, avatar, isSticker: true }), { format, width, pageHeight, pages, hasAlpha, loop, delay } = await sharp(sticker, { animated: true }).metadata()
    assert.deepEqual([format, width, pageHeight, hasAlpha, loop], ['webp', 512, 512, true, 0])
    assert.ok(sticker.length <= 500_000 && delay.reduce((sum, time) => sum + time) < 10_000, `${sticker.length} bytes`)
    const frame = page => sharp(sticker, { page }).ensureAlpha().raw().toBuffer(), [first, last] = [await frame(0), await frame(pages - 1)]
    assert.ok(red(first, 4) < 50)
    // Nothing around the photo.
    assert.equal(first[(256 * 512 + 2) * 4 + 3], 0)
    ends.push(red(last, 4))
  }
  assert.ok(ends[0] > 4000 && ends[1] > ends[0] * 4, ends.join())
})

test('the GIF is a small video that every phone plays', async () => {
  const { video, width, height, gifPlayback, jpegThumbnail } = await renderTomatoes({ name: 'Bo', title: 'wall of shame', seed: 'b', count: 5, avatar }), file = path.join(dir, 'gif.mp4')
  assert.ok(gifPlayback && video.length < 600_000 && Buffer.from(jpegThumbnail, 'base64').length < 10_000)
  writeFileSync(file, video)
  assert.equal(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,pix_fmt,width,height', '-of', 'csv=p=0', file]).toString().trim(), `h264,${width},${height},yuv420p`)
  const frame = (...seek) => execFileSync('ffmpeg', ['-v', 'error', ...seek, '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1e7 })
  assert.ok(red(frame(), 3) < 50 && red(frame('-sseof', '-0.06'), 3) > 20_000)
  // Without a photo it's their cartoon, and an unreadable one counts as none.
  assert.ok((await renderTomatoes({ name: '', title: 'x', seed: 'b', avatar: Buffer.from('nope') })).video)
})

test('a sticker that is too big skips the qualities that would not fit either', async () => {
  const tried = [], sized = bytes => async quality => { tried.push(quality); return Buffer.alloc(Math.round(bytes * quality / 85)) }
  await encode(sized(90), 100)
  assert.deepEqual(tried.splice(0), [85])
  assert.ok((await encode(sized(230), 100)).length <= 100)
  assert.ok(tried.length <= 3, tried.splice(0).join())
  assert.equal(await encode(sized(5000), 100, 60, 25), null)
  // With no lower limit there is always something, even if it's too big.
  assert.ok((await encode(sized(5000), 100)).length > 100)
})

test('a video gets its effect in one go, and a wild one still fits in a sticker', async () => {
  const make = (name, source, ...rest) => { const file = path.join(dir, name); execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', source, ...rest, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', file]); return readFileSync(file) }
  // Turns from red to blue half way, so backwards it starts blue.
  const two = make('two.mp4', 'color=red:s=320x320:r=12:d=1', '-f', 'lavfi', '-i', 'color=blue:s=320x320:r=12:d=1', '-filter_complex', '[0][1]concat')
  const out = await withEffect('reverse', 'video', two), { pages, delay } = await sharp(out).metadata(), middle = async page => [...(await sharp(out, { page }).ensureAlpha().raw().toBuffer()).subarray((256 * 512 + 256) * 4, (256 * 512 + 256) * 4 + 3)]
  const [first, last] = [await middle(0), await middle(pages - 1)]
  assert.ok(first[2] > 180 && first[0] < 60 && last[0] > 180 && last[2] < 60, `${first} ${last}`)
  assert.ok(Math.abs(delay.reduce((sum, time) => sum + time) - 2000) < 150)
  // Nothing but static, which no sticker has room for. It loses frames, but it moves and it can be sent.
  const wild = await withEffect('invert', 'video', make('wild.mp4', 'color=gray:s=512x512:r=12:d=5', '-vf', 'noise=alls=60:allf=t'))
  assert.ok(wild.length <= 500_000 && (await sharp(wild).metadata()).pages > 1, `${wild.length}`)
})
