import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import sharp from 'sharp'
import { laneOf } from '../src/commands.js'
import { videoToSticker } from '../src/media.js'

const dir = mkdtempSync(path.join(tmpdir(), 'speed-'))
after(() => rmSync(dir, { recursive: true, force: true }))

test('games and coins never wait for stickers, the AI or downloads', () => {
  for (const quick of ['bet', 'coins', 'daily', 'job', 'rob', 'crash', 'hangman', 'cancel', 'lb', 'help', 'dice']) assert.equal(laneOf(quick), 'quick', quick)
  // These build on each other, so they stay in order.
  for (const talk of [undefined, 'sticker', 'dead', 'sound', 'tldr']) assert.equal(laneOf(talk), 'talk', talk)
  assert.deepEqual(['song', 'alac', 'mute', 'remove'].map(laneOf), ['slow', 'slow', 'mod', 'mod'])
})

test('text on a moving sticker is on every frame, and the edges stay see-through', async () => {
  const file = path.join(dir, 'v.mp4')
  // Wide and blue, so there is an empty strip above and below it.
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=blue:s=640x200:r=10:d=1', '-f', 'lavfi', '-i', 'color=red:s=40x40:r=10:d=1', '-f', 'lavfi', '-i', 'sine=d=1', '-filter_complex', '[0][1]overlay=x=100+n*20:y=20', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', file])
  const video = readFileSync(file), sticker = await videoToSticker(video, 'MONDAY'), plain = await videoToSticker(video)
  const { format, width, pageHeight, pages, hasAlpha } = await sharp(sticker, { animated: true }).metadata()
  assert.deepEqual([format, width, pageHeight, hasAlpha, pages > 5], ['webp', 512, 512, true, true])
  const frame = (webp, page) => sharp(webp, { page }).ensureAlpha().raw().toBuffer(), at = (data, x, y) => [...data.subarray((y * 512 + x) * 4, (y * 512 + x) * 4 + 4)]
  for (const page of [0, pages - 1]) {
    const [withText, without] = await Promise.all([frame(sticker, page), frame(plain, page)])
    assert.equal(at(withText, 5, 5)[3], 0)
    assert.ok(at(withText, 20, 256)[2] > 200 && at(withText, 20, 256)[3] === 255)
    const white = data => { let count = 0; for (let i = 512 * 400 * 4; i < data.length; i += 4) if (data[i] > 230 && data[i + 1] > 230 && data[i + 3] > 230) count++; return count }
    assert.ok(white(withText) > 2000 && white(without) === 0, `frame ${page}: ${white(withText)}`)
  }
})
