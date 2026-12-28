import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { addonRoots, AddonError, fetchAddonTrack, fetchAudio, formatOf, normalizeRoot, pickTrack } from '../src/addons.js'
import { readCommand, runCommand } from '../src/commands.js'
import { clock, downloadTrack, songFileName, SongError, youtubeId } from '../src/songdl.js'
import { downloadPost } from '../src/posts.js'
import { LINES } from '../src/voice.js'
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

test('a source link keeps its personal key, and a manifest link is the same service', () => {
  assert.equal(normalizeRoot('https://serein.gaury.dev/addon/ephemera/c_abc/'), 'https://serein.gaury.dev/addon/ephemera/c_abc')
  assert.equal(normalizeRoot('https://bitchord-addon.kouzu.in/muzo_live_x/manifest.json'), 'https://bitchord-addon.kouzu.in/muzo_live_x')
  assert.equal(normalizeRoot('https://aertune.aerluc.workers.dev/'), 'https://aertune.aerluc.workers.dev')
  assert.equal(normalizeRoot('http://insecure.example'), null)
  assert.equal(normalizeRoot('not a link'), null)
  assert.deepEqual(addonRoots('https://a.example/k1, https://b.example\nhttps://a.example/k1'), ['https://a.example/k1', 'https://b.example'])
})

test('the source\'s own search picks the right recording', () => {
  const tracks = [
    { id: '1', title: 'Kesariya (Lofi Mix)', artist: 'Somebody', seconds: 250 },
    { id: '2', title: 'Kesariya (From "Brahmastra")', artist: 'Arijit Singh', seconds: 269 },
    { id: '3', title: 'Raataan Lambiyan', artist: 'Jubin Nautiyal', seconds: 230 }
  ]
  assert.equal(pickTrack(tracks, { title: 'Kesariya', artist: 'Arijit Singh', seconds: 269 }).id, '2')
  assert.equal(pickTrack(tracks, { title: 'Kesariya', artist: 'Arijit Singh', seconds: 269 }).title, 'Kesariya (From "Brahmastra")')
  // A song the source doesn't have is no match at all.
  assert.equal(pickTrack(tracks, { title: 'Tum Hi Ho', artist: 'Arijit Singh', seconds: 260 }), null)

  // A lyrics upload with missing duration must not beat the real artist recording even if durations drift slightly.
  const shapeTracks = [
    { id: 'fake', title: 'Ed Sheeran - Shape of you (Lyrics)', artist: 'Deep Ocean', seconds: 0 },
    { id: 'real', title: 'Shape of You', artist: 'Ed Sheeran', seconds: 264 }
  ]
  assert.equal(pickTrack(shapeTracks, { title: 'Shape of You', artist: 'Ed Sheeran', seconds: 234 }).id, 'real')
})

test('the bytes say what they are, whatever the source called them', () => {
  assert.equal(formatOf(Buffer.concat([Buffer.from('fLaC'), Buffer.alloc(64)])), 'flac')
  assert.equal(formatOf(Buffer.concat([Buffer.alloc(4), Buffer.from('ftypM4A '), Buffer.alloc(64)])), 'm4a')
  assert.equal(formatOf(Buffer.concat([Buffer.from('ID3'), Buffer.alloc(64)])), 'mp3')
  assert.equal(formatOf(Buffer.from([0xff, 0xf3, 0x90, 0x64])), 'mp3')
  assert.equal(formatOf(Buffer.from('nope')), 'bin')
})

test('a song is converted and named for the phone', async () => {
  const target = path.join(dir, 'b.flac')
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=d=1', '-c:a', 'flac', target])
  const source = readFileSync(target)
  assert.ok(source.length > 1024)
  const addons = async () => ({ data: source, format: 'flac', bytes: source.length, sampleRate: 44100, bitDepth: 16, found: { title: 'Test Tune', artist: 'Test Artist' } })
  const find = async () => ({ id: 'abcdefghijk', title: 'Test Tune (From "Somewhere")', artist: 'Test Artist', album: 'Somewhere', seconds: 1, link: 'https://youtu.be/abcdefghijk' })

  const mp3 = await downloadTrack('test tune', { format: 'mp3', addons, find })
  assert.deepEqual([mp3.ext, mp3.mimetype, mp3.title, mp3.artist], ['mp3', 'audio/mpeg', 'Test Tune', 'Test Artist'])
  assert.match(mp3.data.subarray(0, 3).toString('latin1'), /ID3/)
  assert.equal(mp3.label, 'MP3 320 kbps')
  assert.equal(songFileName(mp3), 'Test Tune - Test Artist.mp3')
  assert.equal(clock(mp3.seconds), '0:01')

  const lossless = await downloadTrack('test tune', { format: 'flac', addons, find })
  assert.deepEqual([lossless.ext, lossless.mimetype, lossless.label], ['flac', 'audio/flac', 'FLAC 16-bit/44.1 kHz'])
  assert.equal(lossless.data.subarray(0, 4).toString('latin1'), 'fLaC')
  assert.equal(songFileName(lossless), 'Test Tune - Test Artist.flac')

  // The same song again comes off the disk, and the kept file is neither written again nor given more time.
  const kept = path.join(tmpdir(), 'wa-song-cache', 'abcdefghijk')
  const before = [readFileSync(`${kept}.json`, 'utf8'), statSync(`${kept}.flac`).ino]
  const again = await downloadTrack('test tune', { format: 'flac', find, addons: async () => { throw new Error('unexpected') } })
  assert.equal(again.ext, 'flac')
  await downloadTrack('test tune', { format: 'mp3', find, addons: async () => { throw new Error('unexpected') } })
  assert.deepEqual([readFileSync(`${kept}.json`, 'utf8'), statSync(`${kept}.flac`).ino], before)

  // A source that only has AAC is passed on as AAC, never called flac.
  const other = async () => ({ id: 'zzzzzzzzzzz', title: 'Test Tune', artist: 'Test Artist', album: '', seconds: 1 })
  const aac = await downloadTrack('test tune', { format: 'flac', find: other, addons: async () => ({ data: Buffer.concat([Buffer.alloc(4), Buffer.from('ftypM4A '), Buffer.alloc(4000)]), format: 'm4a', bytes: 4008 }) })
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
  for (const [flags, why] of [[{ queued: true }, /still fetching/], [{ retired: true }, /retired/], [{ unset: true }, /set up/], [{ noFlac: true }, /no flac/], [{ tooBig: true }, /too big/], [{}, /\(nope\)/]]) {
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
  const addons = async () => { throw new AddonError('Muzo Data daily quota used up; it resets at 00:00 UTC.', { status: 429 }) }
  const youtube = async (_track, meta) => ({ data: Buffer.from('mp3'), ext: 'mp3', mimetype: 'audio/mpeg', bytes: 3, ...meta, label: 'MP3 320 kbps', source: 'youtube' })

  const song = await downloadTrack('test tune', { format: 'flac', find, addons, youtube })
  assert.deepEqual([song.ext, song.source, song.seconds], ['mp3', 'youtube', 5])
  assert.match(song.fallback.message, /daily quota/)
  assert.equal((await downloadTrack('test tune', { format: 'mp3', find, addons, youtube })).fallback, undefined)

  // With no mp3 either, both reasons are passed on, but nothing technical.
  const failing = error => downloadTrack('test tune', { format: 'flac', find, addons, youtube: async () => { throw error } })
  await assert.rejects(failing(new SongError('blocked')), error => error instanceof SongError && /daily quota/.test(error.message) && error.noMp3 === 'blocked')
  await assert.rejects(failing(new TypeError('/tmp/x is not a function')), error => /daily quota/.test(error.message) && error.noMp3 === 'That song could not be downloaded right now.')
  await assert.rejects(downloadTrack('test tune', { format: 'flac', find, addons, youtube: async () => { throw new SongError('long', { tooLong: true }) } }), /long/)

  const sent = []
  await runCommand({
    command: readCommand('/flac test tune'), request: { sender: ['a@lid'], quotedText: '', attachments: [] }, chatId: 'g',
    send: async (content, options = {}) => { sent.push({ ...content, ...options }) }, chat: { isGroup: true }, fetchTrack: async () => song
  })
  assert.match(sent[0].text, /daily quota.*not lossless/)
  assert.deepEqual([sent[1].audio, sent[1].mimetype, sent[1].ptt, sent[1].document], [song.data, 'audio/mpeg', false, undefined])
  for (const flag of ['queued', 'retired', 'unset', 'noFlac', 'tooBig']) assert.match(LINES.flacMp3(new SongError('x', { [flag]: true })), /not lossless/)
})

test('the owner only hears about lossless links when none of them can be used', async () => {
  const song = { videoId: 'vid1', title: 'Starboy', artist: 'The Weeknd', seconds: 231 }, roots = ['https://addon.example/k1', 'https://addon.example/k2']
  const over = new AddonError('Daily quota used up.', { status: 429 }), missing = new AddonError('Queued.', { status: 404, queued: true })
  // Muzo says "queued" for every song once a link is over its limit, and only the search tells the truth.
  const ask = second => fetchAddonTrack(song, roots, { stream: async () => { throw missing }, search: async root => { if (root.endsWith('k1') || second) throw second ?? over; return [] } })
  await assert.rejects(ask(over), error => error.isOut)
  await assert.rejects(ask(new AddonError('Retired.', { retired: true, status: 401 })), error => error.isOut && error.retired)
  await assert.rejects(ask(null), error => !error.isOut)

  const told = []
  const find = async () => ({ id: 'wwwwwwwwwww', title: 'Test Tune', artist: 'Test Artist', seconds: 5 })
  const youtube = async () => ({ data: Buffer.from('mp3'), ext: 'mp3', seconds: 5 })
  for (const format of ['mp3', 'flac']) await downloadTrack('test tune', { format, find, youtube, onOut: error => told.push(error.status), addons: async () => { throw new AddonError('x', { status: 429, isOut: true }) } })
  await downloadTrack('test tune', { format: 'flac', find, youtube, onOut: () => told.push('no'), addons: async () => { throw missing } })
  assert.deepEqual(told, [429, 429])
  assert.match(LINES.flacOut({}), /00:00 utc.*FLAC_ADDONS/s)
})

test('a retired link and a queued song are told apart', async () => {
  const retired = new AddonError('This Ephemera link was retired.', { retired: true, status: 401 })
  const queued = new AddonError('This track is not in the Muzo catalog yet; it has been queued.', { queued: true, status: 404 })
  assert.equal(retired.retired, true)
  assert.equal(queued.queued, true)
  assert.equal(queued.retired, false)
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
    error => error instanceof AddonError && error.status === 504 && /timed out/i.test(error.message)
  )
})

test('fetchAddonTrack skips duplicate id lookups, retries transient 403s, and tries alternate recordings', async () => {
  const flac = Buffer.concat([Buffer.from('fLaC'), Buffer.alloc(2048)])
  const streamCalls = []
  const fileCalls = []

  // First ID is queued, search returns the same ID plus an alternate cached ID whose signed link 403s once then succeeds.
  const out = await fetchAddonTrack(
    { videoId: 'vid1', title: 'Starboy', artist: 'The Weeknd', seconds: 231 },
    ['https://addon.example/k1'],
    {
      stream: async (_root, id) => {
        streamCalls.push(id)
        if (id === 'vid1') throw new AddonError('This track is not in the Muzo catalog yet; it has been queued.', { queued: true, status: 404 })
        return { url: `https://cdn.example/${id}-${streamCalls.length}.flac`, sampleRate: 48000, bitDepth: 24, encrypted: false }
      },
      search: async () => [
        { id: 'vid1', title: 'Starboy', artist: 'The Weeknd', seconds: 231 },
        { id: 'vid2', title: 'Starboy', artist: 'The Weeknd', seconds: 231 }
      ],
      fetchFile: async url => {
        fileCalls.push(url)
        if (fileCalls.length === 1) throw new AddonError('The file could not be downloaded (403).', { status: 403 })
        return { data: flac, format: 'flac', bytes: flac.length }
      }
    }
  )
  assert.deepEqual(streamCalls, ['vid1', 'vid2', 'vid2'])
  assert.equal(out.format, 'flac')
  assert.equal(out.found.id, 'vid2')

})

test('a used-up link neither hides what a working one says nor stops at the first', async () => {
  const song = { videoId: 'vid1', title: 'Starboy', artist: 'The Weeknd', seconds: 231 }
  const [used, fresh, spare] = ['a', 'b', 'c'].map(key => `https://addon.example/key_${key.repeat(48)}`), other = 'https://other.example/another-long-key-123'
  const missing = new AddonError('This track is not in the Muzo catalog yet; it has been queued.', { queued: true, status: 404 })
  const over = new AddonError('Muzo Data daily quota used up; it resets at 00:00 UTC.', { status: 429 })
  let asked = []
  const ask = (roots, { stream = async () => { throw missing }, search = async root => { if (root === used) throw over; return [] }, ...track } = {}) => {
    asked = []
    const noted = work => async (root, ...rest) => { asked.push(root); return work(root, ...rest) }
    return fetchAddonTrack({ ...song, ...track }, roots, { stream: noted(stream), search: noted(search), fetchFile: async () => { throw new AddonError('That file is too big to send.', { status: 413 }) } })
  }
  const flac = async () => ({ url: 'https://cdn.example/a.flac' })

  // Once it is used up, a link says every song is queued, and only its search tells the truth.
  await assert.rejects(ask([used]), error => error.status === 429 && error.isOut && !error.queued && /daily quota/.test(error.message))
  // The next one works, and its no goes for every other link to the same service, but not for another service.
  await assert.rejects(ask([used, fresh, spare, other]), error => error.queued && error.status === 0 && !error.isOut)
  assert.deepEqual([...new Set(asked)], [used, fresh, other])
  await assert.rejects(ask([fresh, used]), error => error.queued)
  assert.deepEqual([...new Set(asked)], [fresh])
  await assert.rejects(ask([fresh, spare], { videoId: '' }), error => !error.queued && !error.isOut && /does not have/.test(error.message))
  assert.deepEqual(asked, [fresh])
  await assert.rejects(ask([fresh, spare], { stream: flac }), error => error.status === 413)
  assert.deepEqual(asked, [fresh])
  // A source that only stumbled says nothing about the song, and neither does "queued" from a link that wasn't searched.
  await assert.rejects(ask([fresh, spare], { search: async () => { throw new TypeError('fetch failed') } }))
  assert.deepEqual([...new Set(asked)], [fresh, spare])
  await assert.rejects(ask([used, fresh], { title: '', artist: '' }))
  assert.deepEqual([...new Set(asked)], [used, fresh])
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
    const get = (id, format = 'mp3') => downloadTrack(id.includes('/') ? id : `https://youtu.be/${id}`, { format, addons: async () => { throw new AddonError('Queued.', { status: 404, queued: true }) } })
    const song = await get('silhouette1')
    assert.deepEqual([song.title, song.artist, song.seconds, song.data.toString()], ['Silhouette', 'KANA-BOON', 241, 'whole song'])
    assert.equal((await get('silhouette1', 'flac')).fallback.queued, true)
    // A video in a post gets the same second try.
    assert.deepEqual(await downloadPost('https://www.youtube.com/shorts/silhouette1'), [{ kind: 'video', data: Buffer.from('whole song') }])
    for (const [id, why] of [
      ['refused1234', /refused by YouTube/], ['suspicious1', /refused by YouTube/], ['nolookup123', /refused by YouTube/], ['hourlong123', /longer than 20 minutes/],
      ['https://example.com/song.mp3', /could not be downloaded\.$/], ['offline1234', /could not be downloaded right now/],
      ['agelocked12', /age-locked/], ['members1234', /private/], ['deleted1234', /not on YouTube/]
    ]) await assert.rejects(get(id), error => error instanceof SongError && why.test(error.message), id)
    await assert.rejects(get('refused1234', 'flac'), error => error.queued && /refused by YouTube/.test(error.noMp3))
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
