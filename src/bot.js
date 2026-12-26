import { imageToSticker, stickerPreview, stickerToSticker, toModelImage, toOpus, videoToSticker } from './media.js'
import { labelSticker } from './label.js'
import { runCommand } from './commands.js'
import { downloadReel } from './reels.js'
import { claimsHuman, givesAway } from './secrets.js'
import { readStickerRequest } from './shortcut.js'
import { downloadSound, searchSounds } from './sounds.js'
import { help, LINES, systemPrompt } from './voice.js'
import { createWeebStickers } from './weeb.js'

const MAX_MEDIA_BYTES = 16_000_000
const REMEMBER_MEDIA_MS = 10 * 60_000
const REMEMBER_SOUNDS = 100

// Replies that only say "I agree". In weeb mode a sticker says it instead.
const JUST_AGREES = /^(?:fr+|for real|true|facts|real|same|exactly|agreed|yep|yeah|sahi(?: baat)?(?: hai)?|sach)(?: fr| bro| bhai| tbh)*\W*$/i

// The caption renderer turns emojis into white blobs.
const withoutEmojis = text => text?.replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u200d\ufe0f\u20e3]/gu, '').trim()

/** Handles one accepted request. `send` posts to the chat, `download` fetches an attachment. */
export function createBot({ gemini, state, search = searchSounds, fetchSound = downloadSound, fetchReel = downloadReel, weebStickers = createWeebStickers() }) {
  const lastStickers = new Map()
  const lastVisuals = new Map()
  const foundSounds = new Map()
  let soundCount = 0

  return async function handle({ chatId, request, send, download, chat, language = 'english', weeb = false }) {
    const { prompt, isOwner, quotedText, attachments, addressed = true, name = '', quotedName = '' } = request

    const command = prompt.toLowerCase()
    if (command === 'help' || request.command?.name === 'help' || (!command && !attachments.length && !quotedText)) return send({ text: help(isOwner) })
    if (isOwner && (command === 'everyone on' || command === 'everyone off')) {
      const open = command.endsWith('on')
      state.setOpen(chatId, open)
      return send({ text: open ? LINES.everyoneOn : LINES.everyoneOff })
    }
    if (isOwner && command === 'forget') {
      gemini.forget(chatId)
      return send({ text: LINES.forgotten })
    }

    if (attachments.some(({ bytes }) => bytes > MAX_MEDIA_BYTES)) return send({ text: LINES.tooBig })

    const files = new Map()
    const load = attachment => {
      if (attachment.data) return attachment.data
      if (!files.has(attachment)) files.set(attachment, download(attachment))
      return files.get(attachment)
    }

    // "Make it a sticker" often comes one message after the picture, so a recent one still counts.
    const isVisual = ({ kind }) => kind !== 'audio'
    const findVisual = () => {
      const recent = lastVisuals.get(chatId)
      return attachments.find(isVisual) ?? (recent && Date.now() - recent.at < REMEMBER_MEDIA_MS ? recent.attachment : undefined)
    }

    const loadSound = async id => {
      const found = foundSounds.get(id)
      if (!found) throw new Error('Unknown sound_id. Call find_sound first and use an id from its results.')
      return { found, audio: await fetchSound(found) }
    }

    /** A sticker only fits 10 seconds, so for songs Gemini listens for the part worth keeping. */
    const pickPart = async ({ found, audio }, { start, seconds, part }) => {
      if (found.kind !== 'song' || start !== undefined) return { start, seconds }
      const length = Math.min(seconds > 0 ? seconds : 10, 10)
      try {
        const clip = await toOpus(audio, { max: 60 })
        const from = await gemini.findPart({ audio: clip, title: found.title, part, length })
        // Previews are 30 seconds, so keep the whole piece inside.
        return { start: Number.isFinite(from) ? Math.min(Math.max(0, from), 30 - length) : 0, seconds }
      } catch (error) {
        console.error('Could not pick a part:', error.message)
        return { start: 0, seconds }
      }
    }

    const makeSticker = async ({ source, caption: rawCaption, sound, sound_id, sound_start: start, sound_seconds: seconds, sound_part: part }) => {
      const caption = withoutEmojis(rawCaption)
      let sticker
      if (source === 'last_sticker') {
        const last = lastStickers.get(chatId)
        if (!last) throw new Error('There is no earlier sticker from me in this chat. Ask the user to reply to one.')
        sticker = await stickerToSticker(last, caption)
      } else {
        const visual = findVisual()
        if (!visual) throw new Error('There is no picture, GIF, video or sticker. Ask the user to send one or reply to one.')
        const convert = { image: imageToSticker, sticker: stickerToSticker, video: videoToSticker }[visual.kind]
        sticker = await convert(await load(visual), caption)
      }

      let audio
      if (sound === 'attached') {
        const heard = attachments.find(({ kind }) => kind === 'audio') ?? [findVisual()].find(visual => visual?.kind === 'video')
        if (!heard) throw new Error('There is no audio or video. Ask the user to reply to one.')
        audio = await toOpus(await load(heard), { start, seconds }).catch(() => { throw new Error('That file has no usable sound.') })
      } else if (sound === 'found') {
        const sound = await loadSound(sound_id)
        audio = await toOpus(sound.audio, await pickPart(sound, { start, seconds, part }))
      }

      sticker = labelSticker(sticker)
      await send({ sticker, ...(audio && { sound: audio }) })
      lastStickers.set(chatId, sticker)
      return audio ? 'Sticker with sound sent.' : 'Sticker sent.'
    }

    let reacted = false
    const actions = {
      async react_with_sticker({ sticker }) {
        await send({ sticker: labelSticker(weebStickers.read(chatId, sticker)) })
        reacted = true
        return 'Sticker sent.'
      },
      make_sticker: makeSticker,
      async find_sound({ query }) {
        const results = await search(query)
        if (!results.length) return 'Nothing found. Try once more with a shorter or differently spelled query.'
        return results.map(result => {
          const id = `sound${++soundCount}`
          foundSounds.set(id, result)
          if (foundSounds.size > REMEMBER_SOUNDS) foundSounds.delete(foundSounds.keys().next().value)
          return `${id} (${result.kind}): ${result.title}`
        }).join('\n')
      },
      async send_sound({ sound_id, sound_start: start, sound_seconds: seconds }) {
        const audio = await toOpus((await loadSound(sound_id)).audio, { start, seconds, max: 180 })
        await send({ audio, mimetype: 'audio/ogg; codecs=opus', ptt: false })
        return 'Sound sent.'
      },
      async send_reel({ url }) {
        const data = await fetchReel(url)
        await send({ video: data, mimetype: 'video/mp4' })
        // So "make it a sticker" works on the video that was just sent.
        lastVisuals.set(chatId, { at: Date.now(), attachment: { kind: 'video', mimetype: 'video/mp4', bytes: data.length, data } })
        return 'Video sent.'
      },
      async send_poll({ question, options, allow_multiple }) {
        const values = [...new Set(options.map(option => String(option).trim()).filter(Boolean))].slice(0, 12)
        if (values.length < 2) throw new Error('A poll needs at least 2 different options.')
        await send({ poll: { name: question, values, selectableCount: allow_multiple ? 0 : 1 } })
        return 'Poll sent.'
      }
    }

    if (request.command) {
      try {
        return await runCommand({
          command: request.command, request: { ...request, sender: request.sender ?? [] }, chatId, send, chat, load, findVisual, makeSticker,
          sendVideo: actions.send_reel, sendPoll: actions.send_poll, search, fetchSound, fetchReel, state,
          mode: { language, weeb, open: chat?.isGroup ? state.isOpen(chatId) : false }
        })
      } catch (error) {
        console.error(`/${request.command.name} failed:`, error.message)
        // Errors written for people have no technical details in them. Anything else gets a plain answer.
        return send({ text: /^(?:That|Sound search|The downloader) [^/\\]{5,130}\.$/.test(error.message) ? error.message.replace(/ Ask for .*$/, '').toLowerCase() : LINES.failed })
      }
    }

    // Plain sticker requests never touch the AI: it's faster, free, and the picture stays on this device.
    const plain = readStickerRequest(prompt)
    if (plain && (addressed || plain.command) && (plain.caption ? attachments.some(isVisual) : true)) {
      const visual = findVisual()
      if (visual) {
        try {
          await makeSticker({ source: 'attached', caption: plain.caption, sound: 'none' })
        } catch (error) {
          console.error('Sticker failed:', error.message)
          return send({ text: LINES.failed })
        }
        // Later requests like "add vine boom to it" may come without the picture.
        if (visual.kind !== 'sticker') lastVisuals.set(chatId, { at: Date.now(), attachment: { ...visual, data: await load(visual) } })
        gemini.note(chatId, `${prompt}\n[You already made the sticker and sent it.]`)
        return
      }
      if (addressed) return send({ text: LINES.noPicture })
    }

    // A sticker is always answered, but a written reply without a tag may just be friends talking about the bot.
    let forBot = true
    if (!addressed && prompt) {
      const repliedTo = quotedText ? JSON.stringify(quotedText.slice(0, 1000)) : `a ${attachments.at(-1)?.kind ?? 'message'}`
      forBot = gemini.isForBot({ text: prompt, repliedTo }).catch(error => {
        console.error('Could not tell if a reply was for the bot:', error.message)
        return true
      })
      // With only text, the answer is prepared meanwhile. Media is slower and has a tighter limit, so it waits.
      if (attachments.length && !await forBot) return
    }

    const collection = weebStickers.choices(chatId)
    const choices = weeb ? collection : []

    const media = []
    for (const attachment of attachments) {
      const data = await load(attachment)
      if (attachment === attachments.find(isVisual)) lastVisuals.set(chatId, { at: Date.now(), attachment: { ...attachment, data } })
      if (attachment.kind === 'audio') media.push({ type: 'audio', mime_type: attachment.mimetype.split(';')[0] || 'audio/ogg', data: data.toString('base64') })
      else if (attachment.kind === 'video') media.push({ type: 'video', mime_type: 'video/mp4', data: data.toString('base64') })
      else media.push({ type: 'image', mime_type: 'image/jpeg', data: (await (attachment.kind === 'sticker' ? stickerPreview : toModelImage)(data)).toString('base64') })
    }

    // A sticker on its own is answered with a sticker, never with text.
    if (!prompt && attachments[0]?.kind === 'sticker' && collection.length) {
      const name = await gemini.answerSticker({ chatId, media: media.slice(0, 1), choices: collection, quotedText })
      return send({ sticker: labelSticker(weebStickers.read(chatId, name)) })
    }

    const from = chat?.isGroup ? name : ''
    const text = [
      quotedText && `[Replying to ${quotedName === 'your own' ? quotedName : quotedName ? `${quotedName}'s` : 'this'} message: ${JSON.stringify(quotedText.slice(0, 4000))}]`,
      attachments.length && `[Attached: ${attachments.map(({ kind }) => kind).join(', ')}]`,
      `${from ? `${from}: ` : ''}${prompt || '[No text. They have not asked for anything yet, so react in one short line and use no tools.]'}`
    ].filter(Boolean).join('\n')

    let reply = await gemini.chat({
      chatId, language, weeb: choices, isGroup: Boolean(chat?.isGroup), text, about: prompt, proceed: forBot, media,
      runTool: (name, args) => {
        if (!Object.hasOwn(actions, name)) throw new Error(`Unknown tool ${name}`)
        return actions[name](args)
      }
    }).catch(async error => {
      // Nobody should hear about a problem with an answer that wasn't wanted.
      if (!await forBot) return ''
      throw error
    })
    // A reaction sticker is the whole reply.
    const oneOf = lines => lines[Math.floor(Math.random() * lines.length)]
    // It sometimes labels its own line, like "bot: hi".
    reply = reply.replace(/^(?:bot|me|you)\s*:\s+/i, '')
    if (claimsHuman(reply, prompt)) reply = oneOf(LINES.bot)
    else if (givesAway(reply, prompt, systemPrompt(language, choices.length > 0, Boolean(chat?.isGroup)))) {
      // The instructions already forbid this. This catches the times someone talks the model into it.
      reply = oneOf(LINES.nosy)
      gemini.forget(chatId)
    }
    if (!reacted && JUST_AGREES.test(reply) && choices.some(({ name }) => name === 'soft-smile')) await actions.react_with_sticker({ sticker: 'soft-smile' })
    if (reply && !reacted) await send({ text: reply })
  }
}
