import { jidNormalizedUser, normalizeMessageContent } from 'baileys'

const MEDIA = { imageMessage: 'image', stickerMessage: 'sticker', videoMessage: 'video', audioMessage: 'audio' }

const isViewOnce = (message, inner) =>
  Boolean(message?.viewOnceMessage || message?.viewOnceMessageV2 || message?.viewOnceMessageV2Extension || inner?.viewOnce)

/** Ids without device numbers, so the same person always compares equal. */
export const userIds = (...jids) => [...new Set(jids.filter(Boolean).map(jidNormalizedUser).filter(Boolean))]

/** Flattens a WhatsApp message into what the bot needs. View-once media is never exposed. */
export function readMessage(message) {
  const content = normalizeMessageContent(message) ?? {}
  const key = Object.keys(MEDIA).find(name => content[name])
  const body = key ? content[key] : content.extendedTextMessage
  return {
    text: content.conversation || content.extendedTextMessage?.text || body?.caption || '',
    media: key && !isViewOnce(message, body)
      ? { kind: MEDIA[key], mimetype: body.mimetype ?? '', bytes: Number(body.fileLength ?? 0), message: content }
      : null,
    context: body?.contextInfo ?? null
  }
}

/**
 * Decides whether to answer.
 * `me` is the bot account and `owner` the ids of the owner's number.
 * `isGroupOn` tells whether the owner registered this group. In other groups only the owner's
 * /register commands count, everything else is ignored.
 * `isRegistered(ids)` tells whether the owner let this person use the bot, `isOpen` whether this
 * group lets everyone use it, and `isBotMessage(id)` whether the bot sent a message.
 */
export function evaluate({ key, message, me, owner = [], isGroupOn, isOpen, isRegistered, isBotMessage }) {
  const { text, media, context } = readMessage(message)
  const chat = key.remoteJid ?? ''
  const mine = userIds(me.id, me.lid)
  const isGroup = chat.endsWith('@g.us')
  const isDirect = chat.endsWith('@s.whatsapp.net') || chat.endsWith('@lid')
  if (!isGroup && !isDirect) return null
  const isSelfChat = Boolean(key.fromMe) && userIds(chat).some(id => mine.includes(id))

  const sender = isGroup ? userIds(key.participant, key.participantAlt) : userIds(chat, key.remoteJidAlt)
  const isOwner = Boolean(key.fromMe) || sender.some(id => owner.includes(id))
  if (!isOwner && !(isGroup && isOpen) && !isRegistered(sender)) return null

  // Private messages the bot account itself sends to other people are not for the bot. Its chat with itself is.
  if (isDirect && key.fromMe && !isSelfChat) return null

  const mentions = userIds(...(context?.mentionedJid ?? []))
  const mentioned = mentions.some(id => mine.includes(id))
  const repliedToBot = Boolean(context?.stanzaId) && isBotMessage(context.stanzaId)

  let prompt = text
  if (mentioned) for (const id of mine) prompt = prompt.replace(`@${id.split('@')[0]}`, '')
  prompt = prompt.replace(/\s+/g, ' ').trim()

  const [, admin, rest = ''] = prompt.match(/^\/(register|unregister|registered)(?:\s+(.*))?$/i) ?? []
  if (admin && isOwner) {
    const people = mentions.filter(id => !mine.includes(id))
    const quotedPerson = userIds(context?.quotedMessage && context.participant).filter(id => !mine.includes(id))
    const targets = people.length ? people : rest ? [] : quotedPerson
    // "/register hinglish" or "/register english" picks the group's language.
    const language = rest.match(/^(hinglish|english)$/i)?.[1].toLowerCase()
    const number = people.length || language ? '' : rest.replace(/\D/g, '')
    return {
      admin: admin.toLowerCase(),
      targets,
      number,
      language,
      // On its own in a group (optionally with a language), the command is about the group.
      wholeGroup: isGroup && !targets.length && (!rest || Boolean(language))
    }
  }
  if (isGroup && !isGroupOn) return null

  // In a private chat every message is for the bot. Reactions, edits and the like have no text or media.
  const calledDirectly = isDirect && Boolean(text || media)
  if (!calledDirectly && !mentioned && !repliedToBot) return null

  const quoted = context?.quotedMessage ? readMessage(context.quotedMessage) : null
  return {
    prompt,
    isOwner,
    quotedText: quoted?.text ?? '',
    // The message's own media comes first, then the media it replies to.
    attachments: [media, quoted?.media].filter(Boolean)
  }
}
