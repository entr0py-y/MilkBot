import { jidNormalizedUser, normalizeMessageContent, proto } from 'baileys'
import { FOR_ADMINS, readCommand, readUnknown } from './commands.js'
import { isAudioDocument } from './media.js'
import { isPdfDocument } from './pdf.js'

/** People send photos as a file to keep them sharp. */
const isPhoto = ({ mimetype }) => /^image\/(?:jpe?g|png|webp)\b/i.test(mimetype ?? '')
const MEDIA = { imageMessage: 'image', stickerMessage: 'sticker', videoMessage: 'video', audioMessage: 'audio' }

const isViewOnce = (message, inner) =>
  Boolean(message?.viewOnceMessage || message?.viewOnceMessageV2 || message?.viewOnceMessageV2Extension || inner?.viewOnce)

/**
 * WhatsApp sends an HD photo or video twice: the normal one, then an HD copy as a message of its own.
 * Answering both would mean two replies to one picture. Photos in an album are linked too, but are different photos.
 */
export function isExtraCopy(message) {
  const link = message?.messageContextInfo?.messageAssociation ?? normalizeMessageContent(message)?.messageContextInfo?.messageAssociation
  return Boolean(message?.associatedChildMessage || link?.associationType) && link?.associationType !== proto.MessageAssociation.AssociationType.MEDIA_ALBUM
}

/** Everything /copify can take from one message: a file, or words. Null when there is neither, and for view-once. */
export function readCopy(message) {
  const content = normalizeMessageContent(message) ?? {}
  const key = ['imageMessage', 'videoMessage', 'audioMessage', 'stickerMessage', 'documentMessage'].find(name => content[name]), file = content[key]
  if (isViewOnce(message, file)) return null
  if (file) return { media: { kind: MEDIA[key] ?? 'document', mimetype: file.mimetype ?? '', fileName: file.fileName ?? '', bytes: Number(file.fileLength ?? 0), message: content } }

  const place = content.locationMessage ?? content.liveLocationMessage
  const poll = content.pollCreationMessage ?? content.pollCreationMessageV2 ?? content.pollCreationMessageV3
  const contacts = [content.contactMessage, ...content.contactsArrayMessage?.contacts ?? []].filter(Boolean)
  const text = content.conversation || content.extendedTextMessage?.text ||
    (place && [place.name, place.address, `https://maps.google.com/?q=${place.degreesLatitude},${place.degreesLongitude}`].filter(Boolean).join('\n')) ||
    (poll && [poll.name, ...(poll.options ?? []).map(({ optionName }) => `- ${optionName}`)].join('\n')) ||
    (contacts.length && [...contacts.map(({ displayName }) => displayName), ...new Set(numbersOn(message))].filter(Boolean).join('\n')) ||
    [content.eventMessage?.name, content.eventMessage?.description].filter(Boolean).join('\n')
  return text ? { text } : null
}

/** What /copify is about: the replied-to message, or else what came with the command. */
function copyOf(message, context, text) {
  if (context?.quotedMessage) return readCopy(context.quotedMessage)
  const own = readCopy(message), typed = /\/copify\s+([\s\S]+)$/i.exec(text)?.[1].trim()
  return own?.media ? own : typed ? { text: typed } : null
}

/** The text without the bot's own tag in it. */
export const withoutTag = (text, mine) =>
  mine.reduce((rest, id) => rest.replace(`@${id.split('@')[0]}`, ''), text).replace(/\s+/g, ' ').trim()

/** Ids without device numbers, so the same person always compares equal. */
export const userIds = (...jids) => [...new Set(jids.filter(Boolean).map(jidNormalizedUser).filter(Boolean))]

/** Flattens a WhatsApp message into what the bot needs. View-once media is never exposed. */
export function readMessage(message) {
  const content = normalizeMessageContent(message) ?? {}
  const key = Object.keys(MEDIA).find(name => content[name])
  const doc = !key && content.documentMessage && (isAudioDocument(content.documentMessage) || isPdfDocument(content.documentMessage) || isPhoto(content.documentMessage)) ? content.documentMessage : null
  const body = key ? content[key] : doc ?? content.extendedTextMessage
  const media = key && !isViewOnce(message, body)
    ? { kind: MEDIA[key], mimetype: body.mimetype ?? '', bytes: Number(body.fileLength ?? 0), message: content }
    : doc && !isViewOnce(message, doc)
      ? { kind: isPhoto(doc) ? 'image' : 'document', mimetype: doc.mimetype ?? '', fileName: doc.fileName ?? '', bytes: Number(doc.fileLength ?? 0), message: content }
      : null
  return {
    text: content.conversation || content.extendedTextMessage?.text || body?.caption || '',
    media,
    context: body?.contextInfo ?? null
  }
}

/** The numbers on a shared contact. The ones WhatsApp knows come first, and those are complete. */
function numbersOn(message) {
  const content = normalizeMessageContent(message) ?? {}
  const cards = [content.contactMessage, ...content.contactsArrayMessage?.contacts ?? []].map(card => card?.vcard ?? '')
  const lines = cards.flatMap(card => [...card.matchAll(/^(?:item\d+\.)?TEL([^:\r\n]*):([^\r\n]+)/gim)])
  return [...lines.flatMap(([, about]) => /waid=(\d+)/i.exec(about)?.[1] ?? []).map(id => `+${id}`), ...lines.map(([, , number]) => number.trim())]
}

/**
 * Reads "hinglish", "weebmode=on" or both. Null when there is anything else in it.
 * For /unregister they say what to undo, so "weebmode" is enough, and "language" means whichever is set.
 */
function readOptions(text, undo) {
  // The card game is its own switch, like "/register card" or "/register card off".
  const card = /^(?:the )?cards?(?: ?(?:game|mode))?(?:\s*[=:]?\s*(on|off))?$/i.exec(text.trim())
  if (card) return { card: undo || card[1]?.toLowerCase() === 'off' ? 'off' : 'on' }
  if (undo) {
    const weeb = /\bweeb\s*mode\b(?:\s*[=:]?\s*(?:on|off)\b)?/i, language = /\b(hinglish|english|language)\b/i
    if (text.replace(weeb, '').replace(language, '').replace(/[\s,]+/g, '')) return null
    return { language: text.match(language)?.[1].toLowerCase(), weeb: weeb.test(text) ? 'off' : undefined }
  }
  const weeb = /\bweeb\s*mode\s*[=:]?\s*(on|off)\b/i
  const language = /\b(hinglish|english)\b/i
  if (text.replace(weeb, '').replace(language, '').replace(/[\s,]+/g, '')) return null
  return { language: text.match(language)?.[1].toLowerCase(), weeb: text.match(weeb)?.[1].toLowerCase() }
}

/**
 * Decides whether to answer.
 * `me` is the bot account and `owner` the ids of the owner's number.
 * `isGroupOn` tells whether the owner registered this group. In other groups only the owner's
 * /register commands count, everything else is ignored.
 * `isRegistered(ids)` tells whether the owner let this person use the bot, `isOpen` whether this
 * group lets everyone use it, and `isBotMessage(id)` whether the bot sent a message.
 * `isPlayer(ids)` tells whether someone has a /poke journey, which they may play in private.
 */
export function evaluate({ key, message, me, owner = [], isGroupOn, isOpen, isRegistered, isBotMessage, isCardOn = false, isPlayer = () => false }) {
  if (isExtraCopy(message)) return null
  const { text, media, context } = readMessage(message)
  const chat = key.remoteJid ?? ''
  const mine = userIds(me.id, me.lid)
  const isGroup = chat.endsWith('@g.us')
  const isDirect = chat.endsWith('@s.whatsapp.net') || chat.endsWith('@lid')
  if (!isGroup && !isDirect) return null
  const isSelfChat = Boolean(key.fromMe) && userIds(chat).some(id => mine.includes(id))

  const sender = isGroup ? userIds(key.participant, key.participantAlt) : userIds(chat, key.remoteJidAlt)
  const isOwner = Boolean(key.fromMe) || sender.some(id => owner.includes(id))
  // Where the card game is on, everyone in the group can play it, but nothing else.
  const cardCommand = isGroup && isGroupOn && isCardOn && ['cards', 'stones'].includes(readCommand(withoutTag(text, mine))?.name)
  // Whoever wrote a line of lore can take it out, even if they may not use the bot. Whether it's theirs is checked later.
  const loreCommand = isGroup && isGroupOn ? readCommand(withoutTag(text, mine)) : null, removesLore = loreCommand?.name === 'lore' && /^(?:delete|remove|del)\b/i.test(loreCommand.args)
  // A /poke journey is played in private, also by people who only play from an open group.
  const pokeCommand = isDirect && !key.fromMe && readCommand(text)?.name === 'poke' && isPlayer(sender)
  const isGuest = !isOwner && !(isGroup && isOpen) && !isRegistered(sender), allowed = !isGuest || cardCommand || removesLore || pokeCommand
  // Whether someone is an admin is only looked up for a mod command, and later. Everything else from them is ignored.
  const adminCommand = isGroup && isGroupOn && FOR_ADMINS.has(readCommand(withoutTag(text, mine))?.name)
  if (!allowed && !adminCommand) return null

  // Private messages the bot account itself sends to other people are not for the bot. Its chat with itself is.
  if (isDirect && key.fromMe && !isSelfChat) return null

  const mentions = userIds(...(context?.mentionedJid ?? []))
  const mentioned = mentions.some(id => mine.includes(id))
  // The author tells whose message it was, so replies still count after a restart, when the sent ids are forgotten.
  const quotedAuthor = userIds(context?.participant)
  const repliedToBot = Boolean(context?.stanzaId) &&
    (isBotMessage(context.stanzaId) || (!key.fromMe && quotedAuthor.some(id => mine.includes(id))))

  const prompt = mentioned ? withoutTag(text, mine) : text.replace(/\s+/g, ' ').trim()

  const [, admin, rest = ''] = prompt.match(/^\/(register|unregister|registered|r)(?:\s+(.*))?$/i) ?? []
  if (admin && isOwner) {
    const people = mentions.filter(id => !mine.includes(id))
    const quotedPerson = userIds(context?.quotedMessage && context.participant).filter(id => !mine.includes(id))
    const targets = people.length ? people : rest ? [] : quotedPerson
    // WhatsApp's own @all tag, or just typing it
    const everyone = !people.length && (/^@?(?:all|everyone)$/i.test(rest) || (Boolean(context?.nonJidMentions) && /^@/.test(rest)))
    const options = people.length || everyone || !rest ? null : readOptions(rest, /^unregister$/i.test(admin))
    const number = people.length || options ? '' : rest.replace(/\D/g, '')
    return {
      admin: admin.toLowerCase() === 'r' ? 'register' : admin.toLowerCase(),
      targets,
      number,
      language: options?.language,
      weeb: options?.weeb,
      ...(options?.card && { card: options.card }),
      everyone,
      // On its own in a group (optionally with a language or weeb mode), the command is about the group.
      wholeGroup: isGroup && !targets.length && (!rest || Boolean(options))
    }
  }
  if (isGroup && !isGroupOn) return null

  // In a private chat every message is for the bot. Reactions, edits and the like have no text or media.
  const calledDirectly = isDirect && Boolean(text || media)
  const command = readCommand(prompt)
  // Only a command gets a guest this far. Typing one behind the bot's number doesn't make the rest of it a question for the AI.
  if (isGuest && !command) return null
  // A mistyped command gets a suggestion instead of silence.
  const unknown = command ? null : readUnknown(prompt)
  if (!calledDirectly && !mentioned && !repliedToBot && !command && !unknown) return null

  const quoted = context?.quotedMessage ? readMessage(context.quotedMessage) : null
  return {
    prompt,
    isOwner,
    allowed,
    // An untagged reply in a group may be about the bot, or meant for the others, so it still has to be judged.
    addressed: calledDirectly || mentioned || Boolean(command || unknown),
    // Tagged by name, which still gets an answer where AI chat is off.
    mentioned: Boolean(mentioned),
    command,
    unknown,
    sender,
    // Who a command like /kick is about: the people tagged, or the author of the message it replies to.
    // "/kick @bot" isn't about the message it replies to. "@bot /kick" is.
    targets: mentions.some(id => !mine.includes(id)) ? mentions.filter(id => !mine.includes(id)) : mentioned && /^\s*\/\w+\s+@/.test(text) ? [] : quotedAuthor.filter(id => !mine.includes(id)),
    // Whether a command is about the bot itself, like "/ship @Bo @Bot". A tag in front of it only calls the bot.
    tagsMe: mentioned && /^\s*\//.test(text),
    quotedAuthor,
    quotedKey: context?.stanzaId && context.quotedMessage
      ? { remoteJid: chat, id: context.stanzaId, fromMe: quotedAuthor.some(id => mine.includes(id)) || isBotMessage(context.stanzaId), participant: context.participant }
      : null,
    quotedText: quoted?.text ?? '',
    ...(command?.name === 'copify' && { copy: copyOf(message, context, text) }),
    quotedNumbers: context?.quotedMessage ? numbersOn(context.quotedMessage) : [],
    /** With its line breaks, for what someone wants to have kept word for word. */
    raw: text,
    // The message's own media comes first, then the media it replies to.
    attachments: [media, quoted?.media].filter(Boolean)
  }
}
