import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readCommand, runCommand } from '../src/commands.js'
import { copify, CopifyError } from '../src/copify.js'
import { evaluate, readCopy } from '../src/trigger.js'
import { LINES } from '../src/voice.js'

/** A stand-in for the website and its storage. */
function website({ fails = '' } = {}) {
  const calls = []
  const fetchImpl = async (url, { method, headers, body }) => {
    calls.push({ url: String(url).replace(/^https:\/\/[^/]+/, ''), method, headers, body })
    if (fails && url.includes(fails)) return { ok: false, status: 429 }
    return { ok: true, json: async () => ({ code: '7KQ', sender_token: 'secret', ...(JSON.parse(method === 'POST' && body || '{}').items && { uploads: [{ path: 'a b/0.jpg', token: 't&k' }] }) }) }
  }
  return { calls, send: thing => copify(thing, { fetchImpl }) }
}

test('copify takes text in one call, and a file in three', async () => {
  const text = website()
  assert.deepEqual(await text.send({ text: 'hello' }), { code: '7KQ', link: 'https://copify.sylk.monster/?c=7KQ', minutes: 10 })
  assert.deepEqual(text.calls.map(call => [call.method, call.url]), [['POST', '/api/transfers']])
  assert.deepEqual(JSON.parse(text.calls[0].body), { kind: 'text', content: 'hello', expires_minutes: 10 })

  const photo = website()
  await photo.send({ data: Buffer.from('jpg!'), kind: 'image', mimetype: 'image/jpeg' })
  assert.deepEqual(JSON.parse(photo.calls[0].body), { kind: 'image', items: [{ size_bytes: 4, file_name: 'photo.jpg', mime_type: 'image/jpeg' }], expires_minutes: 10 })
  assert.deepEqual(photo.calls.map(call => [call.method, call.url]), [
    ['POST', '/api/transfers'], ['PUT', '/storage/v1/object/upload/sign/transfers/a%20b/0.jpg?token=t%26k'], ['POST', '/api/transfers/7KQ/ready']
  ])
  assert.equal(photo.calls[2].headers['x-sender-token'], 'secret')

  // A voice note, and a photo that was sent as a file, travel as files.
  for (const [thing, name] of [[{ kind: 'audio', mimetype: 'audio/ogg; codecs=opus' }, 'audio.ogg'], [{ kind: 'document', mimetype: 'image/png', fileName: 'scan.png' }, 'scan.png'], [{ kind: 'document', mimetype: 'application/zip' }, 'file']]) {
    const file = website()
    await file.send({ data: Buffer.from('x'), ...thing })
    assert.deepEqual(JSON.parse(file.calls[0].body).items[0], { size_bytes: 1, file_name: name, mime_type: 'application/octet-stream' })
  }

  await assert.rejects(website({ fails: 'ready' }).send({ data: Buffer.from('x') }), error => error instanceof CopifyError && /too many/.test(error.message))
  await assert.rejects(website().send({ text: 'a'.repeat(50_001) }), CopifyError)
  await assert.rejects(copify({ text: 'x' }, { fetchImpl: async () => { throw new TypeError('fetch failed') } }), error => error instanceof CopifyError && !/fetch/.test(error.message))
})

test('/copify reads whatever it replies to, but never view-once', () => {
  assert.deepEqual(readCopy({ conversation: 'hi' }), { text: 'hi' })
  assert.deepEqual(readCopy({ extendedTextMessage: { text: 'https://a.b' } }), { text: 'https://a.b' })
  assert.match(readCopy({ locationMessage: { name: 'Cafe', degreesLatitude: 1.5, degreesLongitude: 2 } }).text, /^Cafe\nhttps:\/\/maps\.google\.com\/\?q=1\.5,2$/)
  assert.equal(readCopy({ pollCreationMessageV3: { name: 'where', options: [{ optionName: 'a' }, { optionName: 'b' }] } }).text, 'where\n- a\n- b')
  const zip = readCopy({ documentMessage: { mimetype: 'application/zip', fileName: 'a.zip', fileLength: 9 } }).media
  assert.deepEqual([zip.kind, zip.fileName, zip.bytes], ['document', 'a.zip', 9])
  assert.equal(readCopy({ imageMessage: { viewOnce: true, mimetype: 'image/jpeg' } }), null)
  assert.equal(readCopy({ viewOnceMessageV2: { message: { videoMessage: {} } } }), null)
  assert.equal(readCopy({ reactionMessage: { text: '👍' } }), null)

  const ask = message => evaluate({ key: { remoteJid: '1@g.us', participant: '2@lid' }, message, me: { id: '9@s.whatsapp.net', lid: '9@lid' }, owner: [], isGroupOn: true, isOpen: true, isRegistered: () => true, isBotMessage: () => false }).copy
  const reply = quotedMessage => ({ extendedTextMessage: { text: '/copify', contextInfo: { stanzaId: 'x', participant: '3@lid', quotedMessage } } })
  assert.deepEqual(ask(reply({ conversation: 'the wifi password is milk' })), { text: 'the wifi password is milk' })
  assert.equal(ask(reply({ imageMessage: { mimetype: 'image/jpeg' } })).media.kind, 'image')
  assert.deepEqual(ask({ conversation: '/copify line one\nline two' }), { text: 'line one\nline two' })
  assert.equal(ask({ imageMessage: { caption: '/copify', mimetype: 'image/jpeg' } }).media.kind, 'image')
  assert.equal(ask({ conversation: '/copify' }), null)
})

test('/copify answers with the code and a qr for it', async () => {
  const sent = [], taken = []
  const run = (copy, more = {}) => {
    sent.length = 0
    return runCommand({
      command: readCommand('/copify'), request: { sender: ['a@lid'], quotedText: '', attachments: [], copy }, chatId: 'g', chat: { isGroup: true },
      send: async content => { sent.push(content) }, load: async () => Buffer.from('file'),
      upload: async thing => { taken.push(thing); return { code: '7KQ', link: 'https://copify.sylk.monster/?c=7KQ', minutes: 10 } }, ...more
    }).then(() => sent)
  }
  const [answer] = await run({ text: 'hello' })
  assert.equal(answer.image.subarray(1, 4).toString(), 'PNG')
  assert.match(answer.caption, /code: \*7KQ\*[\s\S]*\?c=7KQ[\s\S]*once, for 10 minutes/)
  await run({ media: { kind: 'video', mimetype: 'video/mp4', fileName: '', bytes: 4 } })
  assert.deepEqual(taken, [{ text: 'hello' }, { data: Buffer.from('file'), kind: 'video', mimetype: 'video/mp4', fileName: '' }])
  assert.equal((await run(null))[0].text, LINES.copifyHow)
  assert.equal((await run({ media: { kind: 'document', bytes: 60_000_000 } }))[0].text, LINES.copifyBig)
  assert.equal(taken.length, 2)
  assert.equal((await run({ text: 'x' }, { upload: async () => { throw new CopifyError('copify is down') } }))[0].text, 'copify is down')
})
