import assert from 'node:assert/strict'
import { test } from 'node:test'
import { proto } from 'baileys'
import { isAudioDocument } from '../src/media.js'
import { evaluate, readMessage } from '../src/trigger.js'

const me = { id: '911111111111:5@s.whatsapp.net', lid: '999:5@lid' }
const group = '123@g.us'
const tagMe = { mentionedJid: ['999@lid'] }
const run = (over = {}) => evaluate({
  key: { remoteJid: group, fromMe: true, id: 'A' }, message: text('@999 hi', tagMe), me,
  isGroupOn: true, isOpen: false, isRegistered: ids => ids.includes('777@lid'), isBotMessage: id => id === 'BOT', ...over
})
const owner = ['922222222222@s.whatsapp.net', '222@lid']
const text = (body, contextInfo) => ({ extendedTextMessage: { text: body, contextInfo } })
const other = { remoteJid: group, fromMe: false, participant: '555@lid', id: 'B' }

test('answers the owner when tagged', () => assert.equal(run().prompt, 'hi'))
test('ignores untagged messages, and a typed name is not a tag', () => {
  for (const conversation of ['hi gemini', '@gemini hi']) assert.equal(run({ message: { conversation } }), null)
})
test('ignores messages that tag someone else', () => {
  assert.equal(run({ message: text('@555 hi', { mentionedJid: ['555@lid'] }) }), null)
})
test('ignores others unless the group is open', () => {
  assert.equal(run({ key: other }), null)
  assert.equal(run({ key: other, isOpen: true }).isOwner, false)
})
test('ignores private chats with others but allows the self chat', () => {
  assert.equal(run({ key: { remoteJid: '555@s.whatsapp.net', fromMe: true } }), null)
  assert.ok(run({ key: { remoteJid: '999@lid', fromMe: true } }))
})
test('answers replies to the bot', () => {
  const message = { extendedTextMessage: { text: 'again', contextInfo: { stanzaId: 'BOT', quotedMessage: { conversation: 'x' } } } }
  assert.equal(run({ message }).quotedText, 'x')
})
test('the owner is recognised by phone number behind a hidden id', () => {
  const key = { ...other, participantAlt: '922222222222@s.whatsapp.net' }
  const message = { extendedTextMessage: { text: '@999 yo', contextInfo: { mentionedJid: ['999@lid'] } } }
  const result = run({ key, message, owner })
  assert.deepEqual([result.prompt, result.isOwner], ['yo', true])
})
test('collects own and quoted media, but never view-once', () => {
  const message = { imageMessage: { caption: '@999 sticker', mimetype: 'image/jpeg', contextInfo: { ...tagMe, stanzaId: 'Z', quotedMessage: { audioMessage: { mimetype: 'audio/ogg' } } } } }
  assert.deepEqual(run({ message }).attachments.map(a => a.kind), ['image', 'audio'])
  const hidden = { extendedTextMessage: { text: '@999 sticker', contextInfo: { ...tagMe, quotedMessage: { viewOnceMessageV2: { message: { imageMessage: { mimetype: 'image/jpeg' } } } } } } }
  assert.deepEqual(run({ message: hidden }).attachments, [])
})

const ownerDm = { remoteJid: '222@lid', fromMe: false, id: 'D' }
test('the owner and registered people need no tag in a private chat', () => {
  const message = { conversation: 'hi' }
  assert.equal(run({ key: ownerDm, message, owner }).isOwner, true)
  assert.equal(run({ key: { remoteJid: '777:3@lid', fromMe: false }, message, owner }).isOwner, false)
  assert.equal(run({ key: { remoteJid: '555@lid', fromMe: false }, message, owner }), null)
})
test('reactions, statuses and private messages sent from the bot account are ignored', () => {
  assert.equal(run({ key: ownerDm, message: { reactionMessage: { text: 'x' } }, owner }), null)
  assert.equal(run({ key: { remoteJid: 'status@broadcast', participant: '222@lid', fromMe: false }, owner }), null)
  assert.equal(run({ key: { remoteJid: '222@lid', fromMe: true }, owner }), null)
})
test('registered people still have to tag the bot in groups', () => {
  const key = { ...other, participant: '777@lid' }
  assert.equal(run({ key, owner }).isOwner, false)
  assert.equal(run({ key, message: { conversation: 'hi' }, owner }), null)
})
test('only the owner can register people', () => {
  const message = text('/register @555', { mentionedJid: ['555@lid'] })
  assert.deepEqual(run({ key: { ...other, participant: '222@lid' }, message, owner }), { admin: 'register', targets: ['555@lid'], number: '', language: undefined, weeb: undefined, everyone: false, wholeGroup: false })
  assert.equal(run({ key: { ...other, participant: '777@lid' }, message, owner }), null)
  assert.equal(run({ key: { ...other, participant: '777@lid' }, message: text('@999 /register @555', { mentionedJid: ['999@lid', '555@lid'] }), owner }).admin, undefined)
})
test('a phone number with the same digits as the owner hidden id is not the owner', () => {
  assert.equal(run({ key: { ...other, participant: '222@s.whatsapp.net' }, owner }), null)
})
test('register works by reply and by number, not by plain name', () => {
  const key = ownerDm
  const reply = text('/register', { participant: '555@lid', quotedMessage: { conversation: 'x' } })
  assert.deepEqual(run({ key, message: reply, owner }).targets, ['555@lid'])
  assert.equal(run({ key, message: text('/register +91 98765 43210'), owner }).number, '919876543210')
  assert.deepEqual(run({ key, message: text('/register @rahul'), owner }), { admin: 'register', targets: [], number: '', language: undefined, weeb: undefined, everyone: false, wholeGroup: false })
})
test('an unregistered group is ignored, even for the owner and when open to everyone', () => {
  const key = { ...other, participant: '222@lid' }
  const replied = text('hi', { stanzaId: 'BOT', quotedMessage: { conversation: 'x' } })
  for (const over of [{ key }, {}, { key: other, isOpen: true }, { key, message: replied }, { key, message: text('@999 everyone on', tagMe) }]) {
    assert.equal(run({ owner, isGroupOn: false, ...over }), null)
  }
})
test('register takes a language for the group', () => {
  const key = { ...other, participant: '222@lid' }
  assert.equal(run({ key, message: { conversation: '/register hinglish' }, owner, isGroupOn: false }).language, 'hinglish')
  const eng = run({ key, message: { conversation: '/register English' }, owner, isGroupOn: false })
  assert.deepEqual([eng.wholeGroup, eng.language], [true, 'english'])
  assert.equal(run({ key: ownerDm, message: { conversation: '/register hinglish' }, owner }).wholeGroup, false)
})
test('unregister can name one setting, which is not a phone number or a person', () => {
  const read = conversation => { const { language, weeb, targets, number } = run({ message: { conversation } }); return [language, weeb, targets.length, number] }
  assert.deepEqual(read('/unregister hinglish'), ['hinglish', undefined, 0, ''])
  assert.deepEqual(read('/unregister language'), ['language', undefined, 0, ''])
  for (const typed of ['weebmode', 'weebmode=on', 'weeb mode off']) assert.deepEqual(read(`/unregister ${typed}`), [undefined, 'off', 0, ''])
  assert.deepEqual(read('/unregister'), [undefined, undefined, 0, ''])
  assert.equal(run({ message: { conversation: '/set language hinglish' } }).command.args, 'hinglish')
})
test('only the owner can register a group, with the bare command', () => {
  const message = { conversation: '/register' }
  assert.equal(run({ key: { ...other, participant: '222@lid' }, message, owner, isGroupOn: false }).wholeGroup, true)
  assert.equal(run({ key: { ...other, participant: '777@lid' }, message, owner, isGroupOn: false }), null)
  assert.equal(run({ key: ownerDm, message, owner }).wholeGroup, false)
})
test('private chats still work without any registered group', () => {
  assert.ok(run({ key: ownerDm, message: { conversation: 'hi' }, owner, isGroupOn: false }))
})
test('register reads weeb mode, alone or with a language', () => {
  const read = conversation => { const { wholeGroup, language, weeb, number } = run({ message: { conversation }, isGroupOn: false }); return [wholeGroup, language, weeb, number] }
  assert.deepEqual(read('/register weebmode=on'), [true, undefined, 'on', ''])
  assert.deepEqual(read('/register hinglish weebmode = off'), [true, 'hinglish', 'off', ''])
  assert.deepEqual(read('/register Weeb mode on english'), [true, 'english', 'on', ''])
  assert.deepEqual(read('/register weebmode=maybe'), [false, undefined, undefined, ''])
  assert.equal(run({ key: { ...other, participant: '777@lid' }, message: { conversation: '/register weebmode=on' }, owner }), null)
})
test('tags and private chats are addressed to the bot, untagged group replies have to be judged', () => {
  const replied = { stanzaId: 'BOT', quotedMessage: { conversation: 'x' } }
  assert.equal(run().addressed, true)
  assert.equal(run({ message: text('nice', replied) }).addressed, false)
  assert.equal(run({ message: text('@999 nice', { ...replied, ...tagMe }) }).addressed, true)
  assert.equal(run({ key: ownerDm, message: text('nice', replied), owner }).addressed, true)
})
test('the HD copy of a photo is skipped, but album photos are separate', () => {
  const imageMessage = { mimetype: 'image/jpeg' }
  const { HD_IMAGE_DUAL_UPLOAD, HD_VIDEO_DUAL_UPLOAD, MEDIA_ALBUM } = proto.MessageAssociation.AssociationType
  const linked = associationType => ({ messageAssociation: { associationType, parentMessageKey: { id: 'A' } } })
  const dm = message => run({ key: ownerDm, message, owner })
  assert.equal(dm({ imageMessage }).attachments.length, 1)
  assert.equal(dm({ associatedChildMessage: { message: { imageMessage } }, messageContextInfo: linked(HD_IMAGE_DUAL_UPLOAD) }), null)
  assert.equal(dm({ videoMessage: { mimetype: 'video/mp4' }, messageContextInfo: linked(HD_VIDEO_DUAL_UPLOAD) }), null)
  assert.equal(dm({ imageMessage, messageContextInfo: linked(MEDIA_ALBUM) }).attachments.length, 1)
  assert.equal(dm({ imageMessage, messageContextInfo: { deviceListMetadata: {} } }).attachments.length, 1)
})
test('replies to the bot count even after a restart, but not replies to others', () => {
  const reply = participant => text('nah coffee is better', { stanzaId: 'OLD', participant, quotedMessage: { conversation: 'tea clears' } })
  const key = { ...other, participant: '777@lid' }
  for (const me of ['999@lid', '999:5@lid', '911111111111@s.whatsapp.net']) assert.equal(run({ key, message: reply(me) })?.addressed, false, me)
  assert.equal(run({ key, message: reply('555@lid') }), null)
  assert.equal(run({ key: other, message: reply('999@lid') }), null)
  assert.equal(run({ key, message: reply('999@lid'), isGroupOn: false }), null)
  // Someone using the bot's own account and replying to themselves isn't talking to the bot.
  assert.equal(run({ message: reply('999@lid') }), null)
})
test('commands need no tag, but still need a registered group and an allowed person', () => {
  const key = { ...other, participant: '777@lid' }, message = { conversation: '/download https://a.b' }
  assert.deepEqual(run({ key, message }).command, { name: 'download', word: 'download', args: 'https://a.b' })
  assert.equal(run({ key, message }).addressed, true)
  assert.equal(run({ key: other, message }), null)
  assert.equal(run({ key, message, isGroupOn: false }), null)
  for (const conversation of ['use /download', '/r/india', '/10', '/ yaar', '/srs', '/claim x', '/register']) assert.equal(run({ key, message: { conversation } }), null, conversation)
  // One that doesn't exist gets a suggestion, but only from people who may use the bot, where it's on.
  const wrong = { message: { conversation: '/downloads x' } }
  assert.deepEqual([run({ key, ...wrong }).unknown, run({ key, ...wrong }).command, run({ key, ...wrong }).addressed], [{ word: 'downloads', args: 'x' }, null, true])
  assert.deepEqual([run({ key: other, ...wrong }), run({ key, ...wrong, isGroupOn: false })], [null, null])
  const quoted = participant => text('/delete', { stanzaId: 'Q', participant, quotedMessage: { conversation: 'x' } })
  assert.deepEqual(run({ key, message: quoted('555@lid') }).quotedKey, { remoteJid: group, id: 'Q', fromMe: false, participant: '555@lid' })
  assert.equal(run({ key, message: quoted('999@lid') }).quotedKey.fromMe, true)
})
test('mod targets are who is tagged, or who was replied to, never the bot', () => {
  const key = { ...other, participant: '222@lid' }
  const targets = (body, context) => run({ key, message: text(body, context), owner }).targets
  assert.deepEqual(targets('/kick @555', { mentionedJid: ['555@lid', '999@lid'] }), ['555@lid'])
  assert.deepEqual(targets('/kick', { stanzaId: 'Q', participant: '444@lid', quotedMessage: { conversation: 'x' } }), ['444@lid'])
  assert.deepEqual(targets('/kick', { stanzaId: 'Q', participant: '999@lid', quotedMessage: { conversation: 'x' } }), [])
})
test('an unregistered person only gets through with a mod command, marked for an admin check', () => {
  const get = (conversation, over = {}) => run({ key: other, message: { conversation }, owner, ...over })
  assert.equal(get('/mute').allowed, false)
  assert.equal(get('/mute').isOwner, false)
  for (const conversation of ['hi', '/sound x', '/sticker', '/download https://a.b', '/info', '/register']) assert.equal(get(conversation), null, conversation)
  assert.equal(run({ key: other, message: text('@999 hello', tagMe), owner }), null)
  assert.equal(get('/mute', { isGroupOn: false }), null)
  assert.equal(get('/mute', { key: { remoteJid: '555@lid', fromMe: false } }), null)
  assert.equal(get('/mute', { key: { ...other, participant: '777@lid' } }).allowed, true)
})
test('register @all is understood typed or tagged, from the owner only', () => {
  const key = { ...other, participant: '222@lid' }
  for (const message of [{ conversation: '/register @all' }, { conversation: '/register all' }, { conversation: '/unregister @everyone' }, text('/register @all', { nonJidMentions: 1 }), text('/register @tout le monde', { nonJidMentions: 1 })]) {
    const request = run({ key, message, owner, isGroupOn: false })
    assert.deepEqual([request.everyone, request.wholeGroup, request.targets], [true, false, []])
  }
  assert.equal(run({ key: { ...other, participant: '777@lid' }, message: { conversation: '/register @all' }, owner }), null)
  assert.equal(run({ key, message: { conversation: '/register' }, owner }).everyone, false)
  assert.equal(run({ key, message: text('/register @555', { mentionedJid: ['555@lid'] }), owner }).everyone, false)
})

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

test('readMessage exposes audio documents and ignores non-audio or view-once documents', () => {
  const docMsg = readMessage({ documentMessage: { mimetype: 'audio/flac', fileName: 'song.flac', fileLength: 1234, caption: '/transcribe' } })
  assert.equal(docMsg.text, '/transcribe')
  assert.equal(docMsg.media.kind, 'document')
  assert.equal(docMsg.media.fileName, 'song.flac')

  assert.equal(readMessage({ documentMessage: { mimetype: 'application/pdf', fileName: 'notes.pdf' } }).media.kind, 'document')
  assert.equal(readMessage({ documentMessage: { mimetype: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', fileName: 'notes.docx' } }).media, null)
  assert.equal(readMessage({ viewOnceMessageV2: { message: { documentMessage: { mimetype: 'audio/flac', fileName: 'x.flac' } } } }).media, null)
})
