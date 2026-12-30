import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import sharp from 'sharp'
import { createBot } from '../src/bot.js'
import { readCommand } from '../src/commands.js'
import { photoWithEffect, withEffect } from '../src/effects.js'
import { createState } from '../src/state.js'
import { LINES } from '../src/voice.js'

const dir = mkdtempSync(path.join(tmpdir(), 'effects-test-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const SIDE = 512, CLEAR = [0, 0, 0, 0]
/** A sticker of plain colours, one per frame. */
const moving = (colours, delay, loop = 0) => sharp(Buffer.concat(colours.map(colour => Buffer.alloc(SIDE * SIDE * 4, Buffer.from(colour)))), { raw: { width: SIDE, height: SIDE * colours.length, channels: 4, pageHeight: SIDE } }).webp({ lossless: true, delay, loop }).toBuffer()
const still = colour => sharp({ create: { width: SIDE, height: SIDE, channels: 4, background: { r: colour[0], g: colour[1], b: colour[2], alpha: 1 } } }).webp({ lossless: true }).toBuffer()
const RED = [220, 30, 40, 255], GREEN = [20, 180, 60, 255], BLUE = [30, 60, 200, 255]
/** The colour at one place of one frame. */
async function at(webp, page, x, y) { const { data } = await sharp(webp, { page }).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return [...data.subarray((y * SIDE + x) * 4, (y * SIDE + x) * 4 + 4)] }
const isLike = (colour, wanted, off = 14) => colour.every((value, index) => Math.abs(value - wanted[index]) <= off)

test('/reverse plays it backwards, and every frame keeps its time', async () => {
  const out = await withEffect('reverse', 'sticker', await moving([RED, GREEN, BLUE], [100, 200, 300], 2)), { pages, delay, loop } = await sharp(out).metadata()
  assert.deepEqual([pages, delay, loop], [3, [300, 200, 100], 2])
  for (const [page, colour] of [BLUE, GREEN, RED].entries()) assert.ok(isLike(await at(out, page, 256, 256), colour), `frame ${page}`)
  await assert.rejects(withEffect('reverse', 'sticker', await still(RED)), { why: 'still' })
})

test('/invert turns the colours around, and leaves what is see-through', async () => {
  const out = await withEffect('invert', 'sticker', await moving([RED, CLEAR], [100, 250]))
  assert.deepEqual((await sharp(out).metadata()).delay, [100, 250])
  assert.ok(isLike(await at(out, 0, 256, 256), [35, 225, 215, 255]))
  assert.equal((await at(out, 1, 256, 256))[3], 0)
  assert.ok(isLike(await at(await withEffect('invert', 'sticker', await still(GREEN)), 0, 100, 100), [235, 75, 195, 255]))
})

test('/dead is hard black and white, with two hearts in one line on every frame', async () => {
  const out = await withEffect('dead', 'sticker', await moving([RED, GREEN, BLUE], [100, 100, 100]))
  for (const page of [0, 1, 2]) {
    const { data } = await sharp(out, { page }).ensureAlpha().raw().toBuffer({ resolveWithObject: true }), red = { left: 0, right: 0, else: 0 }, rows = { left: [], right: [] }
    for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
      const [r, g, b] = data.subarray((y * SIDE + x) * 4)
      if (r - Math.max(g, b) > 90) { const side = y < 295 ? 'else' : x < 250 ? 'left' : x > 262 ? 'right' : 'else'; red[side]++; rows[side]?.push(y) }
    }
    assert.ok(red.left > 2500 && red.right > 2500 && !red.else, JSON.stringify(red))
    assert.ok(Math.abs(rows.left[0] - rows.right[0]) < 3 && Math.abs(rows.left.at(-1) - rows.right.at(-1)) < 3)
    const [r, g, b] = await at(out, page, 256, 256)
    assert.ok(Math.max(r, g, b) - Math.min(r, g, b) < 12, `${[r, g, b]}`)
  }
  // Two greys end up further apart than they were.
  const greys = await withEffect('dead', 'sticker', await moving([[90, 90, 90, 255], [170, 170, 170, 255]], [100, 100]))
  assert.ok((await at(greys, 1, 256, 100))[0] - (await at(greys, 0, 256, 100))[0] > 130)
})

test('photos stay photos, in their own shape and the right way up', async () => {
  // Lying on its side, the way phones save them. Blue is on the left of the file, so it's at the top of the photo.
  const photo = await sharp({ create: { width: 900, height: 600, channels: 3, background: '#4a90d9' } }).composite([{ input: { create: { width: 450, height: 600, channels: 3, background: '#e8d9b0' } }, left: 450, top: 0 }]).withMetadata({ orientation: 6 }).jpeg().toBuffer()
  const look = async image => { const { data, info } = await sharp(image).raw().toBuffer({ resolveWithObject: true }); return { ...info, at: (x, y) => [...data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3)] } }
  const turned = await look(await photoWithEffect('invert', photo))
  assert.deepEqual([turned.format, turned.width, turned.height, turned.channels], ['raw', 600, 900, 3])
  assert.ok(isLike(turned.at(300, 100), [181, 111, 38]) && isLike(turned.at(300, 800), [23, 38, 79]))
  const dead = await look(await photoWithEffect('dead', photo)), red = { left: 0, middle: 0, right: 0, else: 0 }
  for (let y = 0; y < 900; y++) for (let x = 0; x < 600; x++) { const [r, g, b] = dead.at(x, y); if (r - Math.max(g, b) > 90) red[y < 645 ? 'else' : x < 236 ? 'left' : x > 363 ? 'right' : 'middle']++ }
  assert.ok(red.left > 2500 && red.middle > 2500 && red.right > 2500 && !red.else, JSON.stringify(red))
  // Greys end up further apart on a photo than on a sticker.
  const greys = [100, 160], halves = await sharp({ create: { width: 512, height: 512, channels: 3, background: { r: 100, g: 100, b: 100 } } }).composite([{ input: { create: { width: 256, height: 512, channels: 3, background: { r: 160, g: 160, b: 160 } } }, left: 256, top: 0 }]).png().toBuffer()
  const gap = async image => { const { at } = await look(await sharp(image).removeAlpha().toBuffer()); return at(400, 60)[0] - at(100, 60)[0] }
  const [onPhoto, onSticker] = [await gap(await photoWithEffect('dead', halves)), await gap(await withEffect('dead', 'sticker', await sharp(halves).webp({ lossless: true }).toBuffer()))]
  assert.ok(onPhoto > onSticker + 40 && onSticker > greys[1] - greys[0], `${onPhoto} ${onSticker}`)
  const big = await sharp({ create: { width: 4000, height: 1000, channels: 3, background: '#888' } }).jpeg().toBuffer(), { format, width, height } = await sharp(await photoWithEffect('dead', big)).metadata()
  assert.deepEqual([format, width, height], ['jpeg', 2048, 512])
  await assert.rejects(photoWithEffect('reverse', photo), { why: 'still' })
})

test('odd or endless stickers are refused', async () => {
  await assert.rejects(withEffect('dead', 'sticker', Buffer.from('PK a zip file, not a sticker')), { why: 'odd' })
  await assert.rejects(withEffect('dead', 'sticker', Buffer.from('RIFF1234WEBPVP8 nonsense')), { why: 'odd' })
  const tiny = await sharp(Buffer.concat(Array.from({ length: 201 }, (_, at) => Buffer.alloc(64, Buffer.from([at, 0, 0, 255])))), { raw: { width: 4, height: 804, channels: 4, pageHeight: 4 } }).webp({ lossless: true }).toBuffer()
  await assert.rejects(withEffect('invert', 'sticker', tiny), { why: 'long' })
})

test('the commands send a sticker, or say what they need', async () => {
  const sent = [], handle = createBot({ gemini: {}, state: createState(path.join(dir, 'state.json')) })
  const run = async (prompt, data = null, kind = 'sticker') => {
    sent.length = 0
    await handle({ chatId: `${Math.random()}`, request: { prompt, isOwner: true, quotedText: '', attachments: data ? [{ kind, data, bytes: data.length }] : [], command: readCommand(prompt) }, send: async content => { sent.push(content) }, download: async each => each.data })
    return sent[0]
  }
  const sticker = await moving([RED, BLUE], [100, 100])
  for (const name of ['invert', 'reverse', 'dead']) {
    assert.equal((await run(`/${name}`)).text, LINES.effectHow(name))
    const { sticker: made } = await run(`/${name}`, sticker)
    assert.equal((await sharp(made).metadata()).pages, 2)
    // With the bot's own name on it, like every other one.
    assert.ok(made.includes('sticker-pack-name'))
    assert.equal(sent.length, 1)
  }
  assert.equal((await run('/reverse', await still(RED))).text, LINES.effectStill)
  // A photo comes back as a photo.
  const photo = await sharp({ create: { width: 900, height: 700, channels: 3, background: '#4a90d9' } }).jpeg().toBuffer()
  for (const name of ['invert', 'dead']) {
    const { image, sticker: none } = await run(`/${name}`, photo, 'image'), { format, width, height } = await sharp(image).metadata()
    assert.deepEqual([format, width, height, none], ['jpeg', 900, 700, undefined])
  }
  assert.equal((await run('/reverse', photo, 'image')).text, LINES.effectStill)
  assert.equal((await run('/dead', Buffer.from('PK a zip file, not a sticker'))).text, LINES.effectOdd)
})
