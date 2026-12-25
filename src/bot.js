import { imageToSticker, stickerToSticker, toModelImage, toOpus, videoToSticker } from './media.js'
import { HELP, LINES } from './voice.js'

const MAX_MEDIA_BYTES = 16_000_000
const REMEMBER_MEDIA_MS = 10 * 60_000

// The caption renderer turns emojis into white blobs.
const withoutEmojis = text => text?.replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u200d\ufe0f\u20e3]/gu, '').trim()

/** Handles one accepted request. `send` posts to the chat, `download` fetches an attachment. */
export function createBot({ gemini, state }) {
  const lastStickers = new Map()
  const lastVisuals = new Map()

  return async function handle({ chatId, request, send, download }) {
    const { prompt, isOwner, quotedText, attachments } = request

    const command = prompt.toLowerCase()
    if (command === 'help' || (!command && !attachments.length && !quotedText)) return send({ text: HELP })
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

    const makeSticker = async ({ source, caption: rawCaption, sound, speech_text, voice, style }) => {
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
      if (sound === 'speech') {
        if (!speech_text) throw new Error('speech_text is missing.')
        audio = await toOpus(await gemini.speak({ text: speech_text, voice, style }))
      } else if (sound === 'attached') {
        const heard = attachments.find(({ kind }) => kind === 'audio') ?? [findVisual()].find(visual => visual?.kind === 'video')
        if (!heard) throw new Error('There is no voice note, audio or video. Ask the user to reply to one.')
        audio = await toOpus(await load(heard)).catch(() => { throw new Error('That file has no usable sound.') })
      }

      await send({ sticker, ...(audio && { sound: audio }) })
      lastStickers.set(chatId, sticker)
      return audio ? 'Sticker with sound sent.' : 'Sticker sent.'
    }

    const actions = {
      make_sticker: makeSticker,
      async send_voice_note(args) {
        const audio = await toOpus(await gemini.speak(args), 180)
        await send({ audio, mimetype: 'audio/ogg; codecs=opus', ptt: true })
        return 'Voice note sent.'
      },
      async send_poll({ question, options, allow_multiple }) {
        const values = [...new Set(options.map(option => String(option).trim()).filter(Boolean))].slice(0, 12)
        if (values.length < 2) throw new Error('A poll needs at least 2 different options.')
        await send({ poll: { name: question, values, selectableCount: allow_multiple ? 0 : 1 } })
        return 'Poll sent.'
      }
    }

    const media = []
    for (const attachment of attachments) {
      const data = await load(attachment)
      if (attachment === attachments.find(isVisual)) lastVisuals.set(chatId, { at: Date.now(), attachment: { ...attachment, data } })
      if (attachment.kind === 'audio') media.push({ type: 'audio', mime_type: attachment.mimetype.split(';')[0] || 'audio/ogg', data: data.toString('base64') })
      else if (attachment.kind === 'video') media.push({ type: 'video', mime_type: 'video/mp4', data: data.toString('base64') })
      else media.push({ type: 'image', mime_type: 'image/jpeg', data: (await toModelImage(data)).toString('base64') })
    }

    const text = [
      quotedText && `[Replying to this message: ${JSON.stringify(quotedText.slice(0, 4000))}]`,
      attachments.length && `[Attached: ${attachments.map(({ kind }) => kind).join(', ')}]`,
      prompt || '[No text. They have not asked for anything yet, so react in one short line and use no tools.]'
    ].filter(Boolean).join('\n')

    const reply = await gemini.chat({
      chatId, text, media,
      runTool: (name, args) => {
        if (!Object.hasOwn(actions, name)) throw new Error(`Unknown tool ${name}`)
        return actions[name](args)
      }
    })
    if (reply) await send({ text: reply })
  }
}
