import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'
import { createBot } from '../src/bot.js'
import { readCommand, readUnknown, suggestionsFor } from '../src/commands.js'
import { archiveQuery, cleanFileName, createFinder, downloadFlac, isAudioDocument, isTrusted, licenseLabel, MAX_LOSSLESS_BYTES, pickTrack, tracksOf } from '../src/lossless.js'
import { toAlac, toFlac } from '../src/media.js'
import { readMessage } from '../src/trigger.js'
import { LINES } from '../src/voice.js'

const run = promisify(execFile)

/** A minimal valid 16-bit PCM mono WAV buffer (0.5s 440Hz tone). */
function makeWav(seconds = 0.5, sampleRate = 8000) {
  const samples = Math.floor(seconds * sampleRate)
  const dataSize = samples * 2
  const buf = Buffer.alloc(44 + dataSize)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + dataSize, 4)
  buf.write('WAVE', 8)
  buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(sampleRate, 24)
  buf.writeUInt32LE(sampleRate * 2, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(dataSize, 40)
  for (let i = 0; i < samples; i++) buf.writeInt16LE(Math.round(Math.sin(i * 2 * Math.PI * 440 / sampleRate) * 12000), 44 + i * 2)
  return buf
}

async function probeCodec(buffer) {
  const dir = await mkdtemp(path.join(tmpdir(), 'wa-probe-'))
  try {
    const file = path.join(dir, 'audio')
    await writeFile(file, buffer)
    const { stdout } = await run('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_name', '-of', 'default=noprint_wrappers=1:nokey=1', file])
    return stdout.trim()
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

test('isAudioDocument recognises audio files and ignores non-audio documents', () => {
  for (const doc of [
    { mimetype: 'audio/flac', fileName: 'track' },
    { mimetype: 'audio/mp4; codecs=alac', fileName: 'track' },
    { mimetype: 'application/octet-stream', fileName: 'song.FLAC' },
    { mimetype: 'application/octet-stream', fileName: 'mix.m4a' },
    { mimetype: 'application/ogg', fileName: 'file' },
    { mimetype: 'application/x-flac', fileName: 'x' }
  ]) assert.equal(isAudioDocument(doc), true, JSON.stringify(doc))
  for (const doc of [
    { mimetype: 'application/pdf', fileName: 'notes.pdf' },
    { mimetype: 'application/octet-stream', fileName: 'archive.zip' },
    { mimetype: 'image/png', fileName: 'pic.png' },
    { mimetype: '', fileName: '' }
  ]) assert.equal(isAudioDocument(doc), false, JSON.stringify(doc))
})

test('cleanFileName keeps safe names and swaps audio extensions', () => {
  assert.equal(cleanFileName('My Song.flac', 'm4a'), 'My Song.m4a')
  assert.equal(cleanFileName('Moonlight Sonata (Mv. 1)', 'flac'), 'Moonlight Sonata (Mv. 1)'.replace(/[()]/g, '') + '.flac')
  assert.equal(cleanFileName('../evil/track.mp3', 'm4a'), '..eviltrack.m4a'.replace(/^\.+/, ''))
  assert.equal(cleanFileName('Track 2.0', 'm4a'), 'Track 2.0.m4a')
  assert.equal(cleanFileName('!!!', 'flac'), 'audio.flac')
})

const CC = 'https://creativecommons.org/licenses/by-nc-sa/3.0/us/'
const label = { identifier: 'label001', title: 'Some Release', creator: 'Nice Band', licenseurl: CC, collection: ['somelabel', 'netlabels'], subject: ['ambient', 'piano'] }
const concert = { identifier: 'band2006-10-17.flac16', title: 'Ryan Adams Live at Das Haus on 2006-10-17', creator: 'Ryan Adams', mediatype: 'etree', collection: ['RyanAdams', 'etree'], downloads: 500 }

test('a license alone proves nothing: only sources where somebody checked are used', () => {
  assert.deepEqual([isTrusted(label), isTrusted(concert), isTrusted({ identifier: 'OpenGoldbergVariations' }), isTrusted({ identifier: 'x', creator: 'Kevin MacLeod', licenseurl: CC })], [true, true, true, true])
  // What people upload and call free: a box set, and something straight from a streaming service.
  for (const fake of [
    { identifier: 'Nirvana_With-The-Lights-Out', creator: 'Nirvana', licenseurl: CC, collection: ['opensource_audio', 'community'] },
    { identifier: 'tidal-373381023', creator: 'Various Artists', licenseurl: 'https://creativecommons.org/licenses/by/4.0/', collection: ['opensource_audio'] },
    { identifier: 'best-of-2025', licenseurl: 'https://creativecommons.org/publicdomain/mark/1.0/', collection: 'opensource_audio' },
    { ...label, licenseurl: '' }, { ...label, licenseurl: 'https://evil.org/?next=creativecommons.org/licenses/by/4.0/' }, { ...label, identifier: '../bad' },
    { ...concert, collection: ['GratefulDead', 'etree', 'stream_only'] }, {}
  ]) assert.equal(isTrusted(fake), false, fake.identifier)
  assert.deepEqual([label, concert, { licenseurl: 'http://creativecommons.org/publicdomain/mark/1.0/' }, { licenseurl: 'https://creativecommons.org/publicdomain/zero/1.0/' }].map(licenseLabel), ['CC BY-NC-SA 3.0', 'Live Music Archive', 'Public Domain', 'CC0'])
})

test('tracks: only ones that can be sent, with clean names', () => {
  const file = (name, title, more) => ({ name, title, size: '20000000', length: '231.1', ...more })
  const found = tracksOf([
    file('d1t01.flac', 'Hallelujah # >'), file('02_Some_Other_Song.flac'), file('sub folder/x&y.flac', 'Third', { artist: 'Guest\\' }),
    file('gd77-05-08d1t02.flac'), file('../bad.flac', 'Bad'), file('song.mp3', 'Mp3'), file('huge.flac', 'Huge', { size: String(MAX_LOSSLESS_BYTES + 1) }),
    file('long.flac', 'Long', { length: '33:20' }), file('tiny.flac', 'Tiny', { length: '5' }), file('none.flac', 'None', { size: undefined })
  ], concert)
  assert.deepEqual(found.map(({ title, artist }) => [title, artist]), [['Hallelujah', 'Ryan Adams'], ['Some Other Song', 'Ryan Adams'], ['Third', 'Guest']])
  assert.equal(found[2].url, 'https://archive.org/download/band2006-10-17.flac16/sub%20folder/x%26y.flac')
  assert.deepEqual(tracksOf([file('a.flac', 'A')], { ...label, collection: ['opensource_audio'] }), [])
})

test('picking: the song that is called that, by whoever they named, and otherwise nothing', () => {
  const track = (title, doc, more) => ({ ...tracksOf([{ name: 'a.flac', title, size: '1000000', length: '200', ...more }], doc)[0] })
  const songs = [track('Hallelujah', concert), track('Hallelujah I Love Her So', { ...concert, downloads: 9999 }), track('Vohloo', label, { artist: 'Travis Johnson' }), track('Wonderwall', concert), track('Banana Pancakes', { ...concert, creator: 'Jack Johnson', title: 'Jack Johnson Live at Bonnaroo' })]
  const pick = query => pickTrack(songs, query.split(' '), () => 0)?.title ?? null
  assert.deepEqual(['hallelujah', 'hallelujah ryan adams', 'jack johnson', 'jack johnson banana pancakes', 'ambient piano'].map(pick), ['Hallelujah', 'Hallelujah', 'Banana Pancakes', 'Banana Pancakes', 'Vohloo'])
  // Not somebody else's, and not just anything.
  assert.deepEqual(['wonderwall oasis', 'blinding lights', 'johnson vohloo jack', 'her'].map(pick), [null, null, null, null])
  // A real recording of Chopin comes before a jam with his name in it.
  const nocturne = track('Nocturne op. 9 no. 1 in B-flat minor', { identifier: 'musopen-chopin-complete-works-flac', title: 'The Complete Works of Frédéric Chopin' }), jam = track('Chopin: Nocturne', { ...concert, downloads: 99999 })
  assert.equal(pickTrack([jam, nocturne], ['chopin', 'nocturne']).title, nocturne.title)
})

test('searching: quoted words, the exact name too, and one source being down is fine', async () => {
  assert.equal(archiveQuery('x:y', ['come together', 'live']), 'x:y AND "come together" AND "live"')
  const asked = [], flac = { name: 'a.flac', title: 'Come Together', size: '15000000', length: '320' }
  const answers = url => {
    asked.push(decodeURIComponent(url.replace(/\+/g, ' ')))
    if (url.includes('advancedsearch')) return url.includes('netlabels') ? null : { response: { docs: [concert, { identifier: 'fake', licenseurl: CC, collection: ['opensource_audio'] }] } }
    return url.endsWith(concert.identifier) ? { files: [flac] } : { files: [] }
  }
  const find = createFinder({ fetchImpl: async url => { const answer = answers(url); return answer ? Response.json(answer) : new Response('', { status: 503 }) } })
  assert.equal((await find('"come together" *:*')).title, 'Come Together')
  // Nothing typed can change the search, and what isn't trusted isn't even looked at.
  assert.ok(asked.some(url => url.includes('AND "come together"')) && asked.some(url => url.includes('subject:"come" AND subject:"together"')) && asked.every(url => !url.includes('*:*')) && !asked.some(url => url.endsWith('/fake')))
  assert.deepEqual([await find(''), await find('😭')], [null, null])
  // The recordings on the shelf are only fetched once.
  const shelf = () => asked.filter(url => url.endsWith('/OpenGoldbergVariations')).length
  await find('come together')
  assert.equal(shelf(), 1)
  const down = createFinder({ fetchImpl: async () => new Response('', { status: 503 }) })
  await assert.rejects(down('hallelujah'), /^Error: That archive search is not working right now\.$/)
})

test('downloadFlac enforces archive.org HTTPS allowlist, redirects, and byte cap', async () => {
  await assert.rejects(downloadFlac({ url: 'https://evil.example/song.flac' }), /unknown site/)
  await assert.rejects(downloadFlac({ url: 'http://archive.org/download/a/b.flac' }), /unknown site/)

  // Follows HTTPS redirect inside *.archive.org
  const okFetch = async url => {
    if (url.startsWith('https://archive.org/')) return new Response(null, { status: 302, headers: { location: 'https://dn123.ca.archive.org/0/items/a/b.flac' } })
    return new Response(Buffer.from('fLaCtest'), { status: 200, headers: { 'content-length': '8' } })
  }
  assert.equal((await downloadFlac({ url: 'https://archive.org/download/a/b.flac' }, { fetchImpl: okFetch })).toString(), 'fLaCtest')

  // Rejects redirect leaving archive.org
  const badRedirect = async () => new Response(null, { status: 302, headers: { location: 'https://evil.example/b.flac' } })
  await assert.rejects(downloadFlac({ url: 'https://archive.org/download/a/b.flac' }, { fetchImpl: badRedirect }), /unknown site/)

  // Rejects oversized stream
  const bigFetch = async () => new Response(Buffer.alloc(200), { status: 200 })
  await assert.rejects(downloadFlac({ url: 'https://archive.org/download/a/b.flac' }, { maxBytes: 100, fetchImpl: bigFetch }), /too big/)
})

test('toFlac and toAlac convert real audio with ffmpeg', async () => {
  const wav = makeWav(0.5)
  const flac = await toFlac(wav)
  assert.equal(flac.subarray(0, 4).toString(), 'fLaC')
  assert.equal(await probeCodec(flac), 'flac')

  const alac = await toAlac(flac)
  assert.equal(alac.subarray(4, 8).toString(), 'ftyp')
  assert.equal(await probeCodec(alac), 'alac')
})

test('converting keeps real 24 bits, and does not blow up an mp3', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'wa-bits-')), file = name => path.join(dir, name)
  try {
    await writeFile(file('in.wav'), makeWav(1, 44100))
    await Promise.all([run('ffmpeg', ['-v', 'error', '-i', file('in.wav'), '-c:a', 'libmp3lame', file('a.mp3')]), run('ffmpeg', ['-v', 'error', '-i', file('in.wav'), '-c:a', 'flac', '-sample_fmt', 's32', file('b.flac')])])
    const bits = async data => { await writeFile(file('out'), data); return (await run('ffprobe', ['-v', 'error', '-show_entries', 'stream=bits_per_raw_sample', '-of', 'csv=p=0', file('out')])).stdout.trim() }
    const [mp3, deep] = await Promise.all(['a.mp3', 'b.flac'].map(name => readFile(file(name))))
    assert.deepEqual([await bits(await toFlac(mp3)), await bits(await toAlac(mp3)), await bits(await toFlac(deep)), await bits(await toAlac(deep))], ['16', '16', '24', '24'])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('readMessage exposes audio documents and ignores non-audio or view-once documents', () => {
  const docMsg = readMessage({ documentMessage: { mimetype: 'audio/flac', fileName: 'song.flac', fileLength: 1234, caption: '/alac' } })
  assert.equal(docMsg.text, '/alac')
  assert.equal(docMsg.media.kind, 'document')
  assert.equal(docMsg.media.fileName, 'song.flac')

  assert.equal(readMessage({ documentMessage: { mimetype: 'application/pdf', fileName: 'notes.pdf' } }).media.kind, 'document')
  assert.equal(readMessage({ documentMessage: { mimetype: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', fileName: 'notes.docx' } }).media, null)
  assert.equal(readMessage({ viewOnceMessageV2: { message: { documentMessage: { mimetype: 'audio/flac', fileName: 'x.flac' } } } }).media, null)
})

test('/flac and /alac search, convert, handle errors, and stay off Gemini', async () => {
  const wav = makeWav(0.4)
  const flac = await toFlac(wav)
  const track = { identifier: 'moon', title: 'Moonlight Sonata', artist: 'Beethoven', album: 'Sonatas', bytes: 30e6, license: 'Public Domain', url: 'https://archive.org/download/moon/m.flac', sourceUrl: 'https://archive.org/details/moon' }
  const sent = []
  const handle = createBot({
    songs: true,
    gemini: { chat: async () => { throw new Error('the AI was asked') } },
    state: { isOpen: () => false },
    findFlac: async query => query === 'missing' ? null : track,
    fetchFlac: async () => flac
  })
  const runCmd = async (prompt, attachments = []) => {
    sent.length = 0
    await handle({
      chatId: 'c', chat: { isGroup: true },
      request: { prompt, command: readCommand(prompt), isOwner: false, sender: ['a@lid'], quotedText: '', attachments },
      send: async content => { sent.push(content) },
      download: async attachment => attachment.data
    })
    return sent
  }

  assert.equal((await runCmd('/flac'))[0].text, LINES.flacHow('flac'))
  assert.equal((await runCmd('/alac'))[0].text, LINES.flacHow('alac'))
  assert.equal((await runCmd('/flac missing'))[0].text, LINES.flacNotFound)

  const [coming, flacOut] = await runCmd('/flac moonlight sonata')
  assert.match(coming.text, /got \*Moonlight Sonata\* by Beethoven, 30 mb/)
  assert.equal(flacOut.fileName, 'Moonlight Sonata.flac')
  assert.equal(flacOut.mimetype, 'audio/flac')
  assert.equal(flacOut.document.subarray(0, 4).toString(), 'fLaC')
  assert.match(flacOut.caption, /Public Domain/)
  assert.match(flacOut.caption, /archive\.org\/details\/moon/)

  const [, alacOut] = await runCmd('/alac moonlight sonata')
  assert.equal(alacOut.fileName, 'Moonlight Sonata.m4a')
  assert.equal(alacOut.mimetype, 'audio/mp4')
  assert.equal(await probeCodec(alacOut.document), 'alac')

  // Replying to a FLAC document with /alac converts it and uses its filename (or custom name).
  const [conv1] = await runCmd('/alac', [{ kind: 'document', mimetype: 'audio/flac', fileName: 'Demo Track.flac', bytes: flac.length, data: flac }])
  assert.equal(conv1.fileName, 'Demo Track.m4a')
  assert.equal(conv1.caption, LINES.converted('alac'))
  assert.equal(await probeCodec(conv1.document), 'alac')

  const [conv2] = await runCmd('/flac Custom Name', [{ kind: 'audio', mimetype: 'audio/wav', bytes: wav.length, data: wav }])
  assert.equal(conv2.fileName, 'Custom Name.flac')
  assert.equal(conv2.caption, LINES.converted('flac'))
  assert.equal(await probeCodec(conv2.document), 'flac')

  // Size limit for lossless is 50 MB, distinct from 16 MB for other media.
  assert.equal((await runCmd('/alac', [{ kind: 'document', mimetype: 'audio/flac', fileName: 'big.flac', bytes: MAX_LOSSLESS_BYTES + 1, data: Buffer.alloc(0) }]))[0].text, LINES.audioTooBig)

  // Suggests /flac and /alac on typos/aliases.
  assert.deepEqual(suggestionsFor(readUnknown('/lossless'), false), ['/flac'])
  assert.deepEqual(suggestionsFor(readUnknown('/flca'), false), ['/flac'])
  assert.deepEqual(suggestionsFor(readUnknown('/alca'), false), ['/alac'])
})

test('/flac works in the background, one at a time, and says when it went wrong', async () => {
  const sent = [], jobs = []
  let busy = false, fail = true
  const handle = createBot({ songs: true, gemini: {}, state: { isOpen: () => false }, findFlac: async () => ({ title: 'A', artist: 'B', bytes: 1e6 }), fetchFlac: async () => { if (fail) throw new Error('That track could not be downloaded right now.'); return Buffer.from('fLaC') } })
  const ask = prompt => handle({ chatId: 'c', chat: { isGroup: true, inBackground: work => { if (busy) return false; jobs.push(work); return true } }, request: { prompt, command: readCommand(prompt), isOwner: false, sender: ['a@lid'], quotedText: '', attachments: [] }, send: async content => { sent.push(content) }, download: async () => {} })
  await ask('/flac a')
  // The command is done right away, so nobody else in the chat has to wait.
  assert.equal(sent.length, 0)
  await jobs[0]()
  assert.equal(sent.at(-1).text, 'that track could not be downloaded right now.')
  busy = true
  await ask('/flac a')
  assert.equal(sent.at(-1).text, LINES.flacBusy)
  busy = fail = false
  await ask('/flac a')
  await jobs[1]()
  assert.equal(sent.at(-1).fileName, 'A.flac')
})
