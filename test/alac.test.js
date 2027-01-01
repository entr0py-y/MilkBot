import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { readCommand, runCommand } from '../src/commands.js'
import { toAlac } from '../src/media.js'
import { LINES } from '../src/voice.js'

const dir = mkdtempSync(path.join(tmpdir(), 'alac-test-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args]), file = name => path.join(dir, name)
ffmpeg('-f', 'lavfi', '-i', 'color=pink:s=64x64', '-frames:v', '1', file('cover.jpg'))
/** Noise uses every bit, so losing even one would show. */
function flac(rate, format, title = 'Té st') {
  const target = file(`${rate}.flac`)
  ffmpeg('-f', 'lavfi', '-i', `anoisesrc=d=1:r=${rate}:a=0.8`, '-i', file('cover.jpg'), '-map', '0', '-map', '1', '-c:v', 'copy', '-disposition:v', 'attached_pic', '-c:a', 'flac', '-sample_fmt', format, '-metadata', `title=${title}`, '-metadata', 'artist=Bo', target)
  return readFileSync(target)
}
const samples = data => { writeFileSync(file('x'), data); return execFileSync('ffmpeg', ['-v', 'error', '-i', file('x'), '-map', '0:a:0', '-c:a', 'pcm_s32le', '-f', 's32le', '-'], { maxBuffer: 50_000_000 }) }
const about = data => { writeFileSync(file('y'), data); return execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,sample_rate,bits_per_raw_sample:format_tags=title,artist', '-of', 'compact', file('y')]).toString() }

async function run(text, { attachments = [], data, fetchTrack, quotedText = '' } = {}) {
  const sent = []
  await runCommand({
    command: readCommand(text), request: { sender: ['a@lid'], quotedText, attachments }, chatId: 'g', load: async () => data,
    send: async (content, options = {}) => { sent.push({ ...content, ...options }) }, chat: { isGroup: true }, fetchTrack
  })
  return sent
}

test('a flac becomes alac with the very same samples, its name and its cover', async () => {
  for (const [rate, format, bits] of [[44100, 's16', 16], [96000, 's32', 24]]) {
    const source = flac(rate, format), alac = await toAlac(source), says = about(alac)
    assert.ok(samples(source).equals(samples(alac)), `${bits} bits`)
    assert.match(says, new RegExp(`codec_name=alac\\|sample_rate=${rate}\\|bits_per_raw_sample=${bits}`))
    assert.match(says, /codec_name=mjpeg[\s\S]*title=Té st\|tag:artist=Bo/)
  }
  await assert.rejects(toAlac(Buffer.from('ID3 not a flac')), /not a flac/)
  // A file that's cut off doesn't come back as something that looks fine.
  await assert.rejects(toAlac(flac(44100, 's16').subarray(0, 60)), /^Error: That /)
})

test('/alac as a reply to a flac sends a document', async () => {
  const data = flac(44100, 's16'), flacDoc = { kind: 'document', mimetype: 'audio/flac', fileName: 'My Song.flac', bytes: data.length }
  const [sent, ...more] = await run('/alac', { attachments: [flacDoc], data, quotedText: 'a caption' })
  assert.deepEqual([sent.fileName, sent.mimetype, more.length], ['My Song.m4a', 'audio/mp4', 0])
  assert.ok(samples(sent.document).equals(samples(data)))
  assert.match(sent.caption, /\*Té st\*\n.*Bo.*ALAC 16-bit\/44\.1 kHz/)
  assert.equal((await run('/alac', { attachments: [{ ...flacDoc, fileName: '' }], data }))[0].fileName, 'Té st - Bo.m4a')
  assert.equal((await run('/alac', { attachments: [{ kind: 'audio', mimetype: 'audio/mpeg', bytes: 9 }], data: Buffer.from('ID3 mp3') }))[0].text, LINES.alacNotFlac)
  assert.match((await run('/alac', { attachments: [{ ...flacDoc, bytes: 90_000_000 }] }))[0].text, /too big/)
  assert.equal((await run('/alac'))[0].text, LINES.alacHow)
})

test('/alac with a song name, and never from an mp3', async () => {
  const data = flac(44100, 's16'), song = { data, ext: 'flac', title: 'Test', artist: 'Bo', seconds: 1 }
  const sent = await run('/alac test', { fetchTrack: async (asked, { format, onFound }) => { assert.deepEqual([asked, format], ['test', 'flac']); await onFound({ title: 'Test' }); return song } })
  assert.match(sent[0].text, /\*Test\* in alac/)
  assert.deepEqual([sent[1].fileName, sent[1].quote], ['Té st - Bo.m4a', false])
  assert.equal((await run('/alac test', { fetchTrack: async () => ({ ...song, ext: 'mp3', fallback: new Error('x') }) }))[0].text, LINES.alacNone)
})
