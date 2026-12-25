import { imageToSticker, stickerToSticker, toModelImage, toOpus, videoToSticker } from './media.js'
import { downloadReel } from './reels.js'
import { downloadSound, searchSounds } from './sounds.js'
import { HELP, LINES } from './voice.js'

const MAX_MEDIA_BYTES = 16_000_000
const REMEMBER_MEDIA_MS = 10 * 60_000
const REMEMBER_SOUNDS = 100

// The caption renderer turns emojis into white blobs.
const withoutEmojis = text => text?.replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u200d\ufe0f\u20e3]/gu, '').trim()

/** Handles one accepted request. `send` posts to the chat, `download` fetches an attachment. */
export function createBot({ gemini, state, search = searchSounds, fetchSound = downloadSound, fetchReel = downloadReel }) {
  const lastStickers = new Map()
  const lastVisuals = new Map()
  const foundSounds = new Map()
  let soundCount = 0

  return async function handle({ chatId, request, send, download, language = 'english' }) {
    const { prompt, isOwner, quotedText, attachments } = request

    const command = prompt.toLowerCase()
    if (command === 'help' || command === '/help' || (!command && !attachments.length && !quotedText)) return send({ text: HELP })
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

    const makeSticker = async ({ source, caption: rawCaption, sound, speech_text, sound_id, sound_start: start, sound_seconds: seconds, sound_part: part, voice, style }) => {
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
        audio = await toOpus(await gemini.speak({ text: speech_text, voice, style }), { start, seconds })
      } else if (sound === 'attached') {
        const heard = attachments.find(({ kind }) => kind === 'audio') ?? [findVisual()].find(visual => visual?.kind === 'video')
        if (!heard) throw new Error('There is no voice note, audio or video. Ask the user to reply to one.')
        audio = await toOpus(await load(heard), { start, seconds }).catch(() => { throw new Error('That file has no usable sound.') })
      } else if (sound === 'found') {
        const sound = await loadSound(sound_id)
        audio = await toOpus(sound.audio, await pickPart(sound, { start, seconds, part }))
      }

      await send({ sticker, ...(audio && { sound: audio }) })
      lastStickers.set(chatId, sticker)
      return audio ? 'Sticker with sound sent.' : 'Sticker sent.'
    }

    const actions = {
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
      async send_voice_note(args) {
        const audio = await toOpus(await gemini.speak(args), { max: 180 })
        await send({ audio, mimetype: 'audio/ogg; codecs=opus', ptt: true })
        return 'Voice note sent.'
      },
      async send_reel({ url }) {
        const data = await fetchReel(url)
        await send({ video: data, mimetype: 'video/mp4' })
        // So "make it a sticker" works on the reel that was just sent.
        lastVisuals.set(chatId, { at: Date.now(), attachment: { kind: 'video', mimetype: 'video/mp4', bytes: data.length, data } })
        return 'Reel sent.'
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
      chatId, language, text, media,
      runTool: (name, args) => {
        if (!Object.hasOwn(actions, name)) throw new Error(`Unknown tool ${name}`)
        return actions[name](args)
      }
    })
    if (reply) await send({ text: reply })
  }
}
