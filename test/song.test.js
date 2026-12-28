import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { readCommand, runCommand } from '../src/commands.js'
import { clock, downloadTrack, songFileName, SongError, youtubeId } from '../src/songdl.js'
import { fetchAudio, fetchNetease, formatOf, linkNetease, LosslessError, matchTracks, searchNetease } from '../src/lossless.js'
import { downloadPost } from '../src/posts.js'
import { LINES } from '../src/voice.js'
import { createWaits } from '../src/waits.js'
import { videoInfo } from '../src/youtube.js'
import { save } from '../src/ytdlp.js'

const dir = mkdtempSync(path.join(tmpdir(), 'wa-song-'))
after(() => rmSync(dir, { recursive: true, force: true }))

test('a youtube link is read in every shape it comes in', () => {
  const id = 'dQw4w9WgXcQ'
  for (const link of [
    `https://youtu.be/${id}`, `https://www.youtube.com/watch?v=${id}`, `https://music.youtube.com/watch?v=${id}&list=x`,
    `https://m.youtube.com/shorts/${id}`, `https://www.youtube.com/live/${id}`, `https://youtube.com/embed/${id}`
  ]) assert.equal(youtubeId(`play ${link} please`), id, link)
  for (const text of ['kesariya arijit singh', 'https://open.spotify.com/track/x', 'https://youtu.be/short']) assert.equal(youtubeId(text), '', text)
})

test('the bytes say what they are, whatever the source called them', () => {
  assert.equal(formatOf(Buffer.concat([Buffer.from('fLaC'), Buffer.alloc(64)])), 'flac')
  assert.equal(formatOf(Buffer.concat([Buffer.alloc(4), Buffer.from('ftypM4A '), Buffer.alloc(64)])), 'm4a')
  assert.equal(formatOf(Buffer.concat([Buffer.from('ID3'), Buffer.alloc(64)])), 'mp3')
  assert.equal(formatOf(Buffer.from([0xff, 0xf3, 0x90, 0x64])), 'mp3')
  assert.equal(formatOf(Buffer.from('nope')), 'bin')
})

test('a song is named for the phone', async () => {
  const target = path.join(dir, 'b.flac')
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=d=1', '-c:a', 'flac', target])
  const source = readFileSync(target)
  assert.ok(source.length > 1024)
  const theirs = path.join(dir, 'b.mp3')
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', target, '-metadata', 'title=Theirs', '-metadata', 'comment=163 key', '-b:a', '320k', theirs])
  const file = (data, format) => ({ data, format, bytes: data.length, found: { title: 'Test Tune', artist: 'Test Artist' } })
  const stub = async (_track, { format }) => format === 'mp3' ? file(readFileSync(theirs), 'mp3') : { ...file(source, 'flac'), sampleRate: 44100, bitDepth: 16 }
  const find = async () => ({ id: 'abcdefghijk', title: 'Test Tune (From "Somewhere")', artist: 'Test Artist', album: 'Somewhere', seconds: 1, link: 'https://youtu.be/abcdefghijk' })

  const mp3 = await downloadTrack('test tune', { format: 'mp3', netease: stub, find })
  assert.deepEqual([mp3.ext, mp3.mimetype, mp3.title, mp3.artist], ['mp3', 'audio/mpeg', 'Test Tune', 'Test Artist'])
  assert.match(mp3.data.subarray(0, 3).toString('latin1'), /ID3/)
  assert.equal(mp3.label, 'MP3 320 kbps')
  // Their file is only renamed, never made again, and keeps nothing it said before.
  assert.doesNotMatch(mp3.data.toString('latin1'), /Theirs|163 key/)
  assert.equal(songFileName(mp3), 'Test Tune - Test Artist.mp3')
  assert.equal(clock(mp3.seconds), '0:01')

  // An earlier run of this test may have left its file there.
  rmSync(path.join(tmpdir(), 'wa-song-cache'), { recursive: true, force: true })
  const lossless = await downloadTrack('test tune', { format: 'flac', netease: stub, find })
  assert.deepEqual([lossless.ext, lossless.mimetype, lossless.label], ['flac', 'audio/flac', 'FLAC 16-bit/44.1 kHz'])
  assert.equal(lossless.data.subarray(0, 4).toString('latin1'), 'fLaC')
  assert.equal(songFileName(lossless), 'Test Tune - Test Artist.flac')

  // The same song again comes off the disk, and the kept file is neither written again nor given more time.
  const kept = path.join(tmpdir(), 'wa-song-cache', 'abcdefghijk')
  const before = [readFileSync(`${kept}.json`, 'utf8'), statSync(`${kept}.flac`).ino]
  const again = await downloadTrack('test tune', { format: 'flac', find, netease: async () => { throw new Error('unexpected') } })
  assert.deepEqual([again.ext, again.cached, lossless.cached], ['flac', true, false])
  // /song gets the MP3 itself, which is quicker than making one from the kept FLAC.
  await downloadTrack('test tune', { format: 'mp3', find, netease: stub })
  assert.deepEqual([readFileSync(`${kept}.json`, 'utf8'), statSync(`${kept}.flac`).ino], before)

  // A file that turns out to be AAC is passed on as AAC, never called flac.
  const other = async () => ({ id: 'zzzzzzzzzzz', title: 'Test Tune', artist: 'Test Artist', album: '', seconds: 1 })
  const aac = await downloadTrack('test tune', { format: 'flac', find: other, netease: async () => ({ data: Buffer.concat([Buffer.alloc(4), Buffer.from('ftypM4A '), Buffer.alloc(4000)]), format: 'm4a', bytes: 4008 }) })
  assert.deepEqual([aac.ext, aac.mimetype], ['m4a', 'audio/mp4'])
})

test('/song sends the whole song in native audio player format', async () => {
  const asked = [], sent = []
  const fetchTrack = async (text, { format, onFound }) => {
    asked.push([text, format])
    await onFound({ title: 'Kesariya', artist: 'Arijit Singh', seconds: 269 })
    return { data: Buffer.from('mp3'), ext: 'mp3', mimetype: 'audio/mpeg', bytes: 2048, title: 'Kesariya', artist: 'Arijit Singh', album: '', seconds: 269, label: 'MP3 320 kbps' }
  }
  await runCommand({
    command: readCommand('/song kesariya arijit singh'), request: { sender: ['a@lid'], quotedText: '', attachments: [] }, chatId: 'g',
    send: async (content, options = {}) => { sent.push({ ...content, ...options }) }, chat: { isGroup: true }, fetchTrack
  })
  assert.deepEqual(asked, [['kesariya arijit singh', 'mp3']])
  assert.equal(sent[0].text, LINES.songGetting('Kesariya'))
  const audio = sent[1]
  assert.equal(audio.document, undefined)
  assert.deepEqual([audio.audio, audio.mimetype, audio.ptt, audio.seconds], [Buffer.from('mp3'), 'audio/mpeg', false, 269])
  // The audio answers the command, the note didn't.
  assert.equal(audio.quote, false)

  sent.length = 0
  await runCommand({
    command: readCommand('/song unknown'), request: { sender: ['a@lid'], quotedText: '', attachments: [] }, chatId: 'g',
    send: async (content, options = {}) => { sent.push({ ...content, ...options }) }, chat: { isGroup: true },
    fetchTrack: async () => ({ data: Buffer.from('mp3'), ext: 'mp3', mimetype: 'audio/mpeg', bytes: 1024, title: '', artist: '', album: '', seconds: 0, label: 'MP3 320 kbps' })
  })
  assert.equal('seconds' in sent[0], false)

  sent.length = 0
  await runCommand({ command: readCommand('/song'), request: { sender: ['a@lid'], quotedText: '', attachments: [] }, chatId: 'g', send: async (content, options = {}) => { sent.push({ ...content, ...options }) }, chat: { isGroup: true }, fetchTrack })
  assert.equal(sent[0].text, LINES.songHow)
})

test('/flac sends a flac, or says why it can\'t', async () => {
  const sent = []
  const run = async (fetchTrack, args = 'kesariya') => {
    sent.length = 0
    await runCommand({
      command: readCommand(`/flac ${args}`), request: { sender: ['a@lid'], quotedText: '', attachments: [] }, chatId: 'g',
      send: async (content, options = {}) => { sent.push({ ...content, ...options }) }, chat: { isGroup: true }, fetchTrack
    })
    return sent
  }
  const flacFile = await run(async (text, { onFound }) => {
    await onFound({ title: 'Kesariya' })
    return { data: Buffer.from('fLaC'), ext: 'flac', mimetype: 'audio/flac', bytes: 48_000_000, title: 'Kesariya', artist: 'Arijit Singh', seconds: 269, label: 'FLAC 24-bit/48 kHz' }
  })
  assert.deepEqual([flacFile[1].fileName, flacFile[1].mimetype], ['Kesariya - Arijit Singh.flac', 'audio/flac'])
  assert.match(flacFile[1].caption, /FLAC 24-bit\/48 kHz · 45.8 MB/)

  const aac = await run(async () => ({ data: Buffer.from('m4a'), ext: 'm4a', mimetype: 'audio/mp4', bytes: 1000, title: 'Kesariya', artist: 'Arijit Singh', seconds: 269, label: 'AAC' }))
  assert.equal(aac[0].mimetype, 'audio/mp4')
  assert.match(aac[0].caption, new RegExp(LINES.flacAac))

  // When there is no mp3 either, it says both, and doesn't send people to /song for the same mp3.
  for (const [flags, why] of [[{ noFlac: true }, /no flac/], [{ tooBig: true }, /too big/], [{}, /\(nope\)/]]) {
    const [{ text }, ...more] = await run(async () => { throw Object.assign(new SongError('nope.', flags), { noMp3: 'That song is private.' }) })
    assert.match(text, why)
    assert.match(text, /mp3 too, but that song is private\.$/)
    assert.doesNotMatch(text, /\/song/)
    assert.equal(more.length, 0)
  }
  const long = await run(async () => { throw new SongError('That one is longer than 20 minutes.', { tooLong: true }) })
  assert.equal(long[0].text, 'that one is longer than 20 minutes.')

  const nothing = await run(async () => { throw new SongError('The lossless source does not have this song.', { noFlac: true }) }, '')
  assert.equal(nothing[0].text, LINES.flacHow)
})

test('/flac falls back to a labelled mp3 when there is no flac', async () => {
  const find = async () => ({ id: 'yyyyyyyyyyy', title: 'Test Tune', artist: 'Test Artist', album: '', seconds: 5 })
  const netease = async () => { throw new LosslessError('The flac website did not answer.', { status: 502 }) }
  const youtube = async (_track, meta) => ({ data: Buffer.from('mp3'), ext: 'mp3', mimetype: 'audio/mpeg', bytes: 3, ...meta, label: 'MP3 320 kbps', source: 'youtube' })

  const song = await downloadTrack('test tune', { format: 'flac', find, netease, youtube })
  assert.deepEqual([song.ext, song.source, song.seconds], ['mp3', 'youtube', 5])
  assert.match(song.fallback.message, /did not answer/)
  assert.equal((await downloadTrack('test tune', { format: 'mp3', find, netease, youtube })).fallback, undefined)

  // With no mp3 either, both reasons are passed on, but nothing technical.
  const failing = error => downloadTrack('test tune', { format: 'flac', find, netease, youtube: async () => { throw error } })
  await assert.rejects(failing(new SongError('blocked')), error => error instanceof SongError && /did not answer/.test(error.message) && error.noMp3 === 'blocked')
  await assert.rejects(failing(new TypeError('/tmp/x is not a function')), error => /did not answer/.test(error.message) && error.noMp3 === 'That song could not be downloaded right now.')
  await assert.rejects(downloadTrack('test tune', { format: 'flac', find, netease, youtube: async () => { throw new SongError('long', { tooLong: true }) } }), /long/)

  const sent = []
  await runCommand({
    command: readCommand('/flac test tune'), request: { sender: ['a@lid'], quotedText: '', attachments: [] }, chatId: 'g',
    send: async (content, options = {}) => { sent.push({ ...content, ...options }) }, chat: { isGroup: true }, fetchTrack: async () => song
  })
  assert.match(sent[0].text, /the flac website did not answer.*not lossless/)
  assert.deepEqual([sent[1].audio, sent[1].mimetype, sent[1].ptt, sent[1].document], [song.data, 'audio/mpeg', false, undefined])
  for (const flag of ['noFlac', 'tooBig']) assert.match(LINES.flacMp3(new SongError('x', { [flag]: true })), /not lossless/)
  // A song that just isn't there is said plainly.
  const gone = await downloadTrack('test tune', { format: 'flac', find, youtube, netease: async () => { throw new LosslessError('NetEase does not have this song.', { status: 404, missing: true }) } })
  assert.equal(LINES.flacMp3(gone.fallback), 'no flac for this one. here\'s the mp3 instead, *not lossless*')
})

test('fetchAudio aborts stalled streams promptly with a clean timeout error', async () => {
  const stalled = async (_url, { signal }) => ({
    ok: true,
    url: 'https://cdn.example/song.flac',
    headers: new Headers(),
    body: {
      [Symbol.asyncIterator]: () => ({
        next: () => new Promise((_, reject) => {
          signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
        })
      })
    }
  })
  await assert.rejects(
    () => fetchAudio('https://cdn.example/song.flac', { fetchImpl: stalled, stallMs: 30, totalMs: 500 }),
    error => error instanceof LosslessError && error.status === 504 && /timed out/i.test(error.message)
  )
})

const listed = (title, artist, seconds, more = {}) => ({ id: `${title}|${artist}|${seconds}`, title, artist, aliases: [], names: [], album: '', seconds, isOriginal: false, isCover: false, ...more })

test('only the very same recording counts as the flac of a song', () => {
  const pick = (song, ...tracks) => matchTracks(tracks, song).map(({ title, artist, seconds }) => `${title}|${artist}|${seconds}`)
  const kesariya = { title: 'Kesariya', artist: 'Arijit Singh', seconds: 269 }
  // The right one wins over a lofi flip, a stranger's cover, another length and another song.
  assert.deepEqual(pick(kesariya,
    listed('Kesariya (From "Brahmastra") (Lofi Flip)', 'VIBIE, Arijit Singh', 268), listed('Kesariya', 'Somebody Else', 269),
    listed('Kesariya', 'Arijit Singh', 190), listed('Kesariya Rangi', 'Arijit Singh', 269), listed('Kesariya (From "Brahmastra")', 'Pritam, Arijit Singh', 268)
  ), ['Kesariya (From "Brahmastra")|Pritam, Arijit Singh|268'])
  // When the lofi one is what was asked for, the original is the wrong one.
  assert.deepEqual(pick({ title: 'Kesariya', artist: 'VIBIE, Arijit Singh', seconds: 241, asked: 'Kesariya (Lofi Flip) kesariya lofi' },
    listed('Kesariya', 'Arijit Singh', 241), listed('Kesariya (Lofi Flip)', 'VIBIE, Arijit Singh', 240)), ['Kesariya (Lofi Flip)|VIBIE, Arijit Singh|240'])
  for (const title of ['Kesariya (Live)', 'Kesariya (Remix)', 'Kesariya (Sped Up)', 'Kesariya (伴奏)', 'Kesariya (加速版)']) assert.deepEqual(pick(kesariya, listed(title, 'Arijit Singh', 269)), [], title)
  // Without a singer or a length there is nothing to check a result against.
  assert.deepEqual(pick({ title: 'Kesariya', artist: '', seconds: 269 }, listed('Kesariya', 'Arijit Singh', 269)), [])
  assert.deepEqual(pick({ title: 'Kesariya', artist: 'Arijit Singh', seconds: 0 }, listed('Kesariya', 'Arijit Singh', 269)), [])

  // Japanese singers are often listed only in Japanese. Then it has to come first and be marked as the original.
  const kick = { title: 'KICK BACK', artist: 'Kenshi Yonezu', seconds: 194 }, original = listed('KICK BACK', '米津玄師', 194, { isOriginal: true })
  assert.equal(pick(kick, original).length, 1)
  assert.equal(pick(kick, listed('KICK BACK', '米津玄師', 194)).length, 0)
  assert.equal(pick(kick, listed('Other', 'Someone', 100), original).length, 0)
  assert.equal(pick(kick, listed('KICK BACK', 'Some Band', 194, { isOriginal: true })).length, 0)
  // A cover that says who sang it first is never it, however the singer is written.
  assert.deepEqual(pick({ title: '晴天', artist: '周杰倫', seconds: 270 }, listed('晴天 (原唱 周杰伦)', 'RyaVocal', 271, { isCover: true })), [])
  // A song under its Japanese name, with the English one beside it.
  assert.equal(pick({ title: 'Silhouette', artist: 'KANA-BOON', seconds: 240 }, listed('シルエット', 'KANA-BOON', 242, { names: ['剪影 Silhouette'] })).length, 1)
})

test('the flac comes from the first result that really has one', async () => {
  const flac = Buffer.concat([Buffer.from('fLaC'), Buffer.alloc(2048)]), got = { data: flac, format: 'flac', bytes: flac.length }
  const song = { videoId: 'vid1', title: 'Starboy', artist: 'The Weeknd', seconds: 231 }
  const tracks = [listed('Starboy', 'The Weeknd', 231), listed('Starboy', 'The Weeknd, Daft Punk', 230)]
  const asked = []
  const deps = (more = {}) => ({
    search: async words => { asked.push(words); return tracks },
    link: async id => ({ url: `https://cdn.example/${id.split('|')[2]}`, bytes: flac.length }),
    fetchFile: async () => got, ...more
  })
  const file = await fetchNetease(song, deps())
  assert.deepEqual([file.format, file.found.artist, file.found.seconds], ['flac', 'The Weeknd', 231])
  assert.deepEqual(asked, ['Starboy The Weeknd'])

  // No lossless file for the first one, so the next.
  assert.equal((await fetchNetease(song, deps({ link: async id => id.endsWith('231') ? null : { url: 'https://cdn.example/b', bytes: 0 } }))).found.seconds, 230)
  // A link that is refused, or gives only part of the song, is asked for once more.
  for (const bad of [async () => { throw new LosslessError('refused', { status: 403 }) }, async () => ({ ...got, bytes: 100 })]) {
    let calls = 0
    assert.equal((await fetchNetease(song, deps({ fetchFile: async url => ++calls === 1 ? bad(url) : got }))).format, 'flac')
    assert.equal(calls, 2)
  }
  await assert.rejects(fetchNetease(song, deps({ link: async () => null })), error => error.missing)
  await assert.rejects(fetchNetease(song, deps({ search: async () => [] })), error => error.missing)
  await assert.rejects(fetchNetease(song, deps({ fetchFile: async () => { throw new LosslessError('That file is too big to send.', { status: 413 }) } })), error => error.status === 413)
  // Nothing technical gets out.
  await assert.rejects(fetchNetease(song, deps({ search: async () => { throw new TypeError('fetch failed') } })), error => error instanceof LosslessError && !error.missing && error.message === 'The flac website did not answer.')

  // A link only says which video it is, so the video is asked about first.
  asked.length = 0
  const linked = await fetchNetease({ videoId: 'vid1' }, deps({ describe: async () => ({ title: 'Starboy (Official Audio)', artist: 'The Weeknd', seconds: 231 }) }))
  assert.deepEqual([linked.format, asked], ['flac', ['Starboy The Weeknd']])
  await assert.rejects(fetchNetease({ videoId: 'vid1' }, deps({ describe: async () => null })), error => error.missing)
})

test('the website\'s and youtube\'s answers are read as they really look', async t => {
  let answer, status = 200
  const urls = []
  t.mock.method(globalThis, 'fetch', async url => { urls.push(String(url)); return new Response(JSON.stringify(answer), { status }) })

  answer = { result: { songs: [{ id: 7, name: 'KICK BACK', ar: [{ name: '米津玄師', alias: ['ハチ'] }], al: { name: 'KICK BACK' }, dt: 193_700, originCoverType: 1, alia: ['TV'], tns: ['x'] }, { name: 'no id' }] } }
  assert.deepEqual(await searchNetease('kick back'), [{ id: '7', title: 'KICK BACK', artist: '米津玄師', aliases: ['ハチ'], names: ['x', 'TV'], album: 'KICK BACK', seconds: 194, isOriginal: true, isCover: false }])
  assert.equal(urls.at(-1), 'https://ncm.squid.wtf/api/cloudsearch?keywords=kick+back&limit=10')

  answer = { data: [{ url: 'http://m7.music.126.net/a.flac', type: 'flac', size: 5000, freeTrialInfo: null }] }
  assert.deepEqual(await linkNetease('7'), { url: 'https://m7.music.126.net/a.flac', bytes: 5000 })
  assert.equal(urls.at(-1), 'https://ncm.squid.wtf/api/song/url?id=7&br=999000')
  // A preview, an mp3 or no link at all is no flac.
  for (const file of [{ url: 'http://m7.music.126.net/a.flac', type: 'flac', freeTrialInfo: { start: 0 } }, { url: 'http://m7.music.126.net/a.mp3', type: 'mp3' }, { url: null }]) {
    answer = { data: [file] }
    assert.equal(await linkNetease('7'), null)
  }
  // For /song only NetEase's best mp3 will do.
  answer = { data: [{ url: 'http://m7.music.126.net/a.mp3', type: 'mp3', br: 320000, size: 900, freeTrialInfo: null }] }
  assert.deepEqual(await linkNetease('7', 'mp3'), { url: 'https://m7.music.126.net/a.mp3', bytes: 900 })
  assert.equal(urls.at(-1), 'https://ncm.squid.wtf/api/song/url?id=7&br=320000')
  answer = { data: [{ url: 'http://m7.music.126.net/a.mp3', type: 'mp3', br: 128000 }] }
  assert.equal(await linkNetease('7', 'mp3'), null)
  status = 502
  await assert.rejects(searchNetease('x'), error => error instanceof LosslessError && error.status === 502)
  status = 200

  answer = { videoDetails: { title: 'Kesariya (From "Brahmastra")', author: 'Arijit Singh - Topic', lengthSeconds: '268' } }
  assert.deepEqual(await videoInfo('a'), { title: 'Kesariya (From "Brahmastra")', artist: 'Arijit Singh', seconds: 268 })
  answer = { videoDetails: { title: 'Ed Sheeran - Shape of You (Official Music Video)', author: 'Ed Sheeran', lengthSeconds: '263' } }
  assert.equal((await videoInfo('a')).title, 'Shape of You (Official Music Video)')
  answer = {}
  assert.equal(await videoInfo('a'), null)
})

test('a song comes from yt-dlp, or fails for the reason it really had', async () => {
  const bin = mkdtempSync(path.join(dir, 'bin-')), before = process.env.PATH
  const standIn = (name, code) => writeFileSync(path.join(bin, name), `#!${process.execPath}\n${code}`, { mode: 0o755 })
  standIn('ffprobe', "console.log('10')")
  // The real words of yt-dlp. YouTube refuses its links here until it is allowed to use Node.
  standIn('yt-dlp', `
const args = process.argv.slice(2), id = args.at(-1).slice(-11)
const errors = {
  offline1234: 'Unable to download API page: [Errno 61] Connection refused', agelocked12: 'Sign in to confirm your age. This video may be inappropriate for some users.',
  members1234: 'Join this channel to get access to members-only content like this video, and other exclusive perks.', deleted1234: 'This video is unavailable',
  suspicious1: 'Sign in to confirm you’re not a bot.', nolookup123: 'Requested format is not available. Use --list-formats for a list of available formats'
}
const fail = text => { console.error('ERROR: ' + text); process.exit(1) }
if (args.includes('--dump-single-json')) { console.log('{"formats":[{}],"duration":10}'); process.exit(0) }
if (id === 'hourlong123' || id.endsWith('.mp3')) process.exit(0)
if (errors[id]) fail('[youtube] ' + id + ': ' + errors[id])
if (id === 'refused1234' || !args.includes('--js-runtimes')) fail('unable to download video data: HTTP Error 403: Forbidden')
process.getBuiltinModule('node:fs').writeFileSync(args[args.indexOf('-o') + 1].replace('%(ext)s', args.includes('mp3') ? 'mp3' : 'mp4'), 'whole song')
console.log('Silhouette\\tNA\\tKANA-BOON - Topic\\t241')
`)
  process.env.PATH = `${bin}${path.delimiter}${before}`
  try {
    const get = (id, format = 'mp3') => downloadTrack(id.includes('/') ? id : `https://youtu.be/${id}`, { format, netease: async () => { throw new LosslessError('Not there.', { status: 404, missing: true }) } })
    const song = await get('silhouette1')
    assert.deepEqual([song.title, song.artist, song.seconds, song.data.toString()], ['Silhouette', 'KANA-BOON', 241, 'whole song'])
    assert.equal((await get('silhouette1', 'flac')).fallback.noFlac, true)
    // A video in a post gets the same second try.
    assert.deepEqual(await downloadPost('https://www.youtube.com/shorts/silhouette1'), [{ kind: 'video', data: Buffer.from('whole song') }])
    for (const [id, why] of [
      ['refused1234', /refused by YouTube/], ['suspicious1', /refused by YouTube/], ['nolookup123', /refused by YouTube/], ['hourlong123', /longer than 20 minutes/],
      ['https://example.com/song.mp3', /could not be downloaded\.$/], ['offline1234', /could not be downloaded right now/],
      ['agelocked12', /age-locked/], ['members1234', /private/], ['deleted1234', /not on YouTube/]
    ]) await assert.rejects(get(id), error => error instanceof SongError && why.test(error.message), id)
    await assert.rejects(get('refused1234', 'flac'), error => error.noFlac && /refused by YouTube/.test(error.noMp3))
    await assert.rejects(get('hourlong123', 'flac'), error => error.tooLong && !error.noMp3)
  } finally {
    process.env.PATH = before
  }
})

test('a link youtube cuts off is fetched again with node, from scratch', async () => {
  const folder = mkdtempSync(path.join(dir, 'save-')), runs = []
  const refused = Object.assign(new Error('Command failed'), { stderr: 'ERROR: unable to download video data: HTTP Error 403: Forbidden\n' })
  const exec = (...answers) => async (name, args, options) => {
    runs.push({ name, args, options, found: readdirSync(folder) })
    const answer = answers[runs.length - 1]
    if (answer instanceof Error) { writeFileSync(path.join(folder, 'song.m4a.part'), 'half'); await new Promise(done => { setTimeout(done, 30) }); throw answer }
    return answer
  }
  const go = (answers, timeout = 180_000) => { runs.length = 0; return save(folder, ['-x', '--', 'link'], { timeout, maxBuffer: 5, exec: exec(...answers) }) }

  assert.deepEqual(await go([{ stdout: 'a' }]), { stdout: 'a' })
  assert.equal(runs.length, 1)

  assert.deepEqual(await go([refused, { stdout: 'b' }]), { stdout: 'b' })
  assert.deepEqual(runs.map(({ name, found }) => [name, found]), [['yt-dlp', []], ['yt-dlp', []]])
  // Its own arguments stay last, because the link comes after "--".
  const always = ['--ignore-config', '--no-warnings', '--quiet']
  assert.deepEqual(runs.map(({ args }) => args), [[...always, '-x', '--', 'link'], [...always, '--js-runtimes', 'node', '--remote-components', 'ejs:github', '-x', '--', 'link']])
  for (const { options } of runs) assert.equal(options.maxBuffer, 5)
  // Both tries share the time.
  assert.ok(runs[0].options.timeout > 170_000 && runs[0].options.timeout <= 180_000 && runs[0].options.timeout - runs[1].options.timeout >= 25)

  for (const said of [
    'Unable to download API page: HTTP Error 403: Forbidden', 'unable to download video data: timed out', 'No video formats found!', 'Requested format is not available.',
    'Sign in to confirm you’re not a bot.', 'Video unavailable. The current session has been rate-limited by YouTube for up to an hour.'
  ]) assert.deepEqual(await go([Object.assign(new Error('Command failed'), { stderr: `ERROR: [youtube] x: ${said}` }), { stdout: 'c' }]), { stdout: 'c' }, said)

  await assert.rejects(go([refused, refused]), error => error === refused)
  assert.equal(runs.length, 2)
  // Anything else would only fail the same way again, and so would a try without enough time.
  const gone = Object.assign(new Error('Command failed'), { stderr: 'ERROR: Video unavailable' })
  await assert.rejects(go([gone]), error => error === gone)
  await assert.rejects(go([refused], 5000), error => error === refused)
  assert.equal(runs.length, 1)
})

test('a big file comes in parts side by side, and in one piece when that fails', async () => {
  const whole = Buffer.concat([Buffer.from('fLaC'), Buffer.from({ length: 2_500_001 }, (_, at) => at % 251)])
  const server = (part = (from, to) => ({ status: 206, range: `bytes ${from}-${to}/${whole.length}`, data: whole.subarray(from, to + 1) })) => {
    const asked = []
    const fetchImpl = async (url, { headers }) => {
      asked.push(headers.range ?? 'all')
      const [, from, to] = /bytes=(\d+)-(\d+)/.exec(headers.range ?? '') ?? []
      const { status, range, data } = headers.range ? part(Number(from), Number(to)) : { status: 200, data: whole }
      return { ok: status < 300, status, url: String(url), headers: new Headers(range ? { 'content-range': range } : {}), body: [data] }
    }
    return { asked, get: (bytes = whole.length) => fetchAudio('https://cdn.example/a', { bytes, fetchImpl }) }
  }

  const good = server()
  assert.ok((await good.get()).data.equals(whole))
  assert.deepEqual(good.asked, ['bytes=0-625001', 'bytes=625002-1250003', 'bytes=1250004-1875005', 'bytes=1875006-2500004'])

  // Parts refused, ignored, cut short or of a file of another size: the whole file is asked for after all.
  for (const part of [
    () => ({ status: 403, data: Buffer.alloc(0) }), () => ({ status: 200, data: whole }),
    (from, to) => ({ status: 206, range: `bytes ${from}-${to}/${whole.length}`, data: whole.subarray(from, to) }),
    (from, to) => ({ status: 206, range: `bytes ${from}-${to}/999`, data: whole.subarray(from, to + 1) })
  ]) {
    const bad = server(part)
    assert.ok((await bad.get()).data.equals(whole))
    assert.equal(bad.asked.at(-1), 'all')
  }
  // A small file, or one of unknown size, isn't worth splitting.
  for (const bytes of [0, 1000]) {
    const small = server()
    await small.get(bytes)
    assert.deepEqual(small.asked, ['all'])
  }
})

test('slow commands say how long they usually take, from the last times', async () => {
  const data = {}
  const waits = createWaits({ store: { data, save() {} } })
  assert.equal(waits.usual('song'), 8)
  for (const seconds of [100, ...Array(9).fill(4), 14]) waits.took('song', seconds * 1000)
  assert.deepEqual([data.song.length, waits.usual('song')], [10, 5])
  assert.equal(LINES.songGetting('Kesariya', 5), 'getting *Kesariya*… usually takes about 5s')

  const sent = []
  const run = (text, more) => runCommand({
    command: readCommand(text), request: { sender: ['a@lid'], quotedText: '', attachments: [] }, chatId: 'g',
    send: async content => { sent.push(content) }, chat: { isGroup: true }, waits, ...more
  })
  const fetchTrack = cached => async (_text, { onFound }) => {
    await onFound({ title: 'Kesariya' })
    return { data: Buffer.from('fLaC'), ext: 'flac', mimetype: 'audio/flac', bytes: 4, title: 'Kesariya', artist: 'Arijit Singh', seconds: 269, label: 'FLAC', cached }
  }
  await run('/flac kesariya', { fetchTrack: fetchTrack(false) })
  assert.equal(sent[0].text, LINES.flacGetting('Kesariya', 12))
  assert.equal(data.flac.length, 1)
  // One off the disk, or one that failed, says nothing about the usual wait.
  await run('/flac kesariya', { fetchTrack: fetchTrack(true) })
  await run('/flac kesariya', { fetchTrack: async () => { throw new SongError('nope.') } })
  assert.equal(data.flac.length, 1)

  sent.length = 0
  await run('/download https://a.b/c', { sendPost: async () => {} })
  assert.deepEqual([sent[0].text, data.download.length], [LINES.fetching(8), 1])
  await assert.rejects(run('/download https://a.b/c', { sendPost: async () => { throw new Error('gone') } }), /gone/)
  assert.equal(data.download.length, 1)
})
