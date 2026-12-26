import { toOpus, toPicture } from './media.js'
import { LINES } from './voice.js'

const ALIASES = {
  s: 'sticker', sticker: 'sticker', dl: 'download', download: 'download', mp3: 'audio', audio: 'audio', song: 'song', sound: 'sound',
  toimg: 'image', image: 'image', poll: 'poll', del: 'delete', delete: 'delete', tagall: 'tagall', ping: 'ping', help: 'help'
}
const MAX_DELETE = 20
const LINK = /https?:\/\/[^\s<>"]+/i
const VARIANT = /remix|cover|lo-?fi|slowed|reverb|sped|karaoke|8-?bit|instrumental|piano|nightcore/i

/** Reads "/sticker MONDAY" into { name, args }. Null when it isn't one of these commands. */
export function readCommand(prompt) {
  const [, word, args = ''] = prompt.match(/^\/([a-z0-9]+)(?:\s+(.*))?$/is) ?? []
  const name = word && Object.hasOwn(ALIASES, word.toLowerCase()) ? ALIASES[word.toLowerCase()] : null
  return name ? { name, args: args.trim() } : null
}

/** The best match without asking the AI: the first result, but originals before remixes nobody asked for. */
const best = (results, kind, query) => {
  const fitting = results.filter(result => result.kind === kind)
  return (VARIANT.test(query) ? null : fitting.find(({ title }) => !VARIANT.test(title))) ?? fitting[0]
}

/** Runs a slash command. None of these use the AI. */
export async function runCommand({ command: { name, args }, request, chatId, send, chat, load, findVisual, makeSticker, sendVideo, sendPoll, search, fetchSound, fetchReel }) {
  const { attachments, quotedText, isOwner, sender, quotedKey } = request
  const say = text => send({ text })
  const link = (args.match(LINK) ?? quotedText.match(LINK))?.[0]
  const sendAudio = async (data, max) => send({ audio: await toOpus(data, { max }), mimetype: 'audio/ogg; codecs=opus', ptt: false })

  const commands = {
    async sticker() {
      if (!findVisual()) return say(LINES.noPicture)
      await makeSticker({ source: 'attached', caption: args, sound: 'none' })
    },
    async download() {
      if (!link) return say(LINES.noLink)
      await sendVideo({ url: link })
    },
    async audio() {
      const heard = attachments.find(({ kind }) => kind === 'audio' || kind === 'video')
      if (!heard && !link) return say(LINES.noAudio)
      await sendAudio(heard ? await load(heard) : await fetchReel(link), 180)
    },
    song: () => findAndSend('song'),
    sound: () => findAndSend('meme'),
    async image() {
      const sticker = attachments.find(({ kind }) => kind === 'sticker')
      if (!sticker) return say(LINES.noSticker)
      await send({ image: await toPicture(await load(sticker)) })
    },
    async poll() {
      const [question, ...options] = args.split('|').map(part => part.trim()).filter(Boolean)
      if (new Set(options).size < 2) return say(LINES.pollHow)
      await sendPoll({ question, options })
    },
    async delete() {
      const count = Math.min(Number(args.match(/^\d+$/)?.[0] ?? 0), MAX_DELETE)
      if (count) {
        const keys = chat.lastSent(count)
        if (!keys.length) return say(LINES.nothingToDelete)
        for (const key of keys) await chat.remove(key)
        return
      }
      if (!quotedKey) return say(LINES.deleteHow)
      if (quotedKey.fromMe) return chat.remove(quotedKey)
      if (!chat.isGroup) return say(LINES.deleteOnlyMine)
      // Anyone who may use the bot can remove what it said. Other people's messages take a real admin.
      const group = await chat.group()
      if (!isOwner && !group.isAdmin(sender)) return say(LINES.deleteNotAllowed)
      if (!group.botIsAdmin) return say(LINES.needAdmin)
      await chat.remove(quotedKey)
    },
    async tagall() {
      if (!chat.isGroup) return say(LINES.groupsOnly)
      const group = await chat.group()
      if (!isOwner && !group.isAdmin(sender)) return say(LINES.adminsOnly)
      const tags = group.members.map(id => `@${id.split('@')[0]}`).join(' ')
      await send({ text: args ? `${args}\n\n${tags}` : tags, mentions: group.members })
    },
    ping: () => say(LINES.ping)
  }

  async function findAndSend(kind) {
    if (!args) return say(LINES.findHow(kind))
    const found = best(await search(args), kind, args)
    if (!found) return say(LINES.notFound)
    await sendAudio(await fetchSound(found), 60)
  }

  return commands[name]()
}
