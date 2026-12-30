import { createActivity } from './activity.js'
import { photoWithEffect, withEffect } from './effects.js'
import { imageToSticker, stickerPreview, stickerToSticker, toModelImage, toOpus, videoToSticker } from './media.js'
import { labelSticker } from './label.js'
import { createCoins } from './coins.js'
import { createPeople } from './people.js'
import { config } from './config.js'
import { FOR_ADMINS, inWords, runCommand, suggestionsFor } from './commands.js'
import { asksForAnswer, createFlags } from './flags.js'
import { isBombMessage, wantsCompany } from './bomb.js'
import { readFuse, wantsBomb } from './fuse.js'
import { createHangman } from './hangman.js'
import { downloadPost } from './posts.js'
import { isBadMedia, isOffline } from './trouble.js'
import { createPhotos } from './photos.js'
import { personOf, runningGame } from './play.js'
import { asksAboutIt, claimsHuman, givesAway } from './secrets.js'
import { readStickerRequest } from './shortcut.js'
import { downloadSound, searchSounds } from './sounds.js'
import { previewOf } from './youtube.js'
import { asksHowTo, help, isGamePage, isHelpTopic, LINES, systemPrompt } from './voice.js'
import { drawRules } from './rulecard.js'
import { createWeebStickers } from './weeb.js'
import { fetchAnimeGif } from './anime.js'

const MAX_MEDIA_BYTES = 16_000_000
/** The commands that do something with a file. For all others it doesn't matter what they reply to. */
const USES_FILES = new Set(['sticker', 'image', 'audio', 'pdf', 'strip', 'rename', 'compress', 'resize', 'ocr', 'transcribe', 'steal', 'ask', 'invert', 'reverse', 'dead'])
const REMEMBER_MEDIA_MS = 10 * 60_000
const REMEMBER_SOUNDS = 100
const STICKER_EVERY_MS = 5000
/** Errors that say something about what someone sent, and nothing about how the bot is doing. */
const THEIRS = /longer than|too big|not a public|no photo or video|normal link|phones cannot play|unknown site/

// The caption renderer turns emojis into white blobs.
const withoutEmojis = text => text?.replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u200d\ufe0f\u20e3]/gu, '').trim()

/** Handles one accepted request. `send` posts to the chat, `download` fetches an attachment. */
export function createBot({ rulesPicture = drawRules, gemini, state, search = searchSounds, fetchSound = downloadSound, songs = config.songs, preview = previewOf, fetchPost = downloadPost, weebStickers = createWeebStickers(), activity = createActivity(), coins = createCoins(), hangman = createHangman(), flags = createFlags(), wyr = null, lore = null, bomb = null, fuse = null, pokeGuess = null, pokeZoom = null, people = createPeople(), closest = null, math = null, scramble = null, photos = createPhotos(), poke = null, cards = null, portrait = async () => null, stones = null, dice = null, lottery = null, duels = null, matchBets = null, imposter = null, ttt = null, roulette = null, crash = null, taboo = null, bounties = null, sketch = null, survive = null, usage = null, reminders = null, waits = null, pageLink = null, fetchReaction = fetchAnimeGif, trouble = { failed() {}, worked() {} }, limit = () => 'ok', adminLimit = limit }) {
  const lastStickers = new Map()
  const lastVisuals = new Map()
  const foundSounds = new Map()
  /** When the bot last reacted with a sticker in each chat. */
  const reactedAt = new Map()
  let soundCount = 0

  /** Does something that can break on its own, and keeps track of how it went. One bad link says little, `needs` in a row say that it's broken. */
  const watched = (what, needs, work) => async (...args) => {
    try {
      const result = await work(...args)
      trouble.worked(what)
      return result
    } catch (error) {
      if (THEIRS.test(error.message)) trouble.worked(what)
      // A moment without internet is no news, unless it goes on and on.
      else trouble.failed(what, error, { needs: isOffline(error) ? needs + 4 : needs })
      throw error
    }
  }
  fetchPost = watched('downloads', 3, fetchPost)
  search = watched('song and sound search', 2, search)
  fetchSound = watched('sounds', 3, fetchSound)
  const [readText, transcribe, summarize, roast, catchUp, translate, askAbout] = ['readText', 'transcribe', 'summarize', 'roast', 'catchUp', 'translate', 'askAbout'].map(name => watched('ai', 2, request => gemini[name](request)))
  const chatWithAi = watched('ai', 2, request => gemini.chat(request)), answerSticker = watched('ai', 2, request => gemini.answerSticker(request))

  return async function handle({ chatId, request, send, download, chat, language = 'english', weeb = false }) {
    const { prompt, isOwner, quotedText, attachments, addressed = true, name = '', quotedName = '' } = request

    if ((request.command || request.unknown) && !isOwner) {
      // Admins may have to act on several people quickly, so their commands have their own, higher limit.
      const pace = (FOR_ADMINS.has(request.command?.name) ? adminLimit : limit)(`${chatId} ${personOf(request.sender ?? [])}`)
      if (pace === 'ignore' || (pace === 'warn' && request.allowed === false)) return
      if (pace === 'warn') return send({ text: LINES.slowDown })
    }

    if (request.unknown) return send({ text: LINES.didYouMean(suggestionsFor(request.unknown, isOwner)) })

    const command = prompt.toLowerCase()
    if (command === 'help' || isHelpTopic(/^help (\S+)$/.exec(command)?.[1]) || request.command?.name === 'help' || (!command && !attachments.length && !quotedText)) {
      const topic = request.command?.name === 'help' ? request.command.args : command.replace(/^help\s*/i, '')
      if (request.command && request.allowed !== false) {
        usage?.ran('help', request.sender)
        if (request.sender?.length) stones?.mark?.(chatId, request.sender, request.name, 'commands')
      }
      const text = help(isOwner, topic)
      // A game's rules also come as a picture, with the same words below it.
      if (isGamePage(topic)) {
        const image = await rulesPicture(text).catch(error => { console.error('Could not draw the rules:', error.message); return null })
        if (image) return send({ image, caption: text })
      }
      return send({ text })
    }
    if (isOwner && (command === 'everyone on' || command === 'everyone off')) {
      if (chat && !chat.isGroup) return send({ text: LINES.groupsOnly })
      const open = command.endsWith('on')
      state.setOpen(chatId, open)
      return send({ text: open ? LINES.everyoneOn : LINES.everyoneOff })
    }
    if (isOwner && command === 'forget') {
      gemini.forget(chatId)
      return send({ text: LINES.forgotten })
    }

    // People send stickers in bursts. One gets an answer, and the rest of the burst is dropped before it costs anything.
    const onlySticker = !prompt && attachments[0]?.kind === 'sticker'
    if (onlySticker && Date.now() - (reactedAt.get(chatId) ?? -Infinity) < STICKER_EVERY_MS) return

    if ((!request.command || USES_FILES.has(request.command.name)) && attachments.some(({ bytes }) => bytes > MAX_MEDIA_BYTES)) return send({ text: LINES.tooBig })

    const files = new Map()
    const load = attachment => {
      if (attachment.data) return attachment.data
      if (!files.has(attachment)) files.set(attachment, download(attachment))
      return files.get(attachment)
    }

    // "Make it a sticker" often comes one message after the picture, so a recent one still counts.
    const isVisual = ({ kind }) => kind === 'image' || kind === 'sticker' || kind === 'video'
    const findVisual = () => {
      const recent = lastVisuals.get(chatId)
      return attachments.find(isVisual) ?? (recent && Date.now() - recent.at < REMEMBER_MEDIA_MS ? recent.attachment : undefined)
    }

    const loadSound = async id => {
      const found = foundSounds.get(id)
      if (!found) throw new Error('Unknown sound_id. Call find_sound first and use an id from its results.')
      return { found, audio: await fetchSound(found) }
    }

    /** The whole song, as a link with the video's own picture. */
    const sendVideo = async (video, options) => send({ text: LINES.fullSong(video.name, video.link), linkPreview: await preview(video) }, options)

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

    /** Changes the sticker, photo or video someone means. A photo stays a photo, the others come as a sticker. Returns false when there is none. */
    const changeSticker = async effect => {
      const visual = findVisual()
      if (!visual) return false
      if (visual.kind === 'image') { await send({ image: await photoWithEffect(effect, await load(visual)) }); return true }
      const sticker = labelSticker(await withEffect(effect, visual.kind, await load(visual)))
      await send({ sticker })
      lastStickers.set(chatId, sticker)
      return true
    }

    /** Sends a finished picture as a sticker, which later requests can still change. */
    const postSticker = async picture => {
      const sticker = labelSticker(await imageToSticker(picture))
      await send({ sticker })
      lastStickers.set(chatId, sticker)
    }

    const oneOf = lines => lines[Math.floor(Math.random() * lines.length)]
    /** What the AI wrote, made safe to send. Its instructions already forbid leaks, so this catches the times someone talks it into one. */
    const presentable = written => {
      // It sometimes labels its own line, like "bot: hi".
      const reply = written.trim().replace(/^(?:bot|me|you)\s*:\s+/i, '')
      if (claimsHuman(reply, prompt)) return oneOf(LINES.bot)
      // The AI can read the board and is good at it. For a flag, telling ends the round.
      if (hangman.isSpoiled(chatId, reply)) return LINES.hangNoHelp
      if (pokeGuess?.isSpoiled(chatId, reply) || pokeZoom?.isSpoiled(chatId, reply) || closest?.isSpoiled(chatId, reply) || math?.isSpoiled(chatId, reply) || scramble?.isSpoiled(chatId, reply) || sketch?.isSpoiled(chatId, reply) || (flags.race?.isOn(chatId) && flags.isSpoiled(chatId, reply))) return LINES.raceNoHelp
      if (flags.isSpoiled(chatId, reply)) return `${reply}\n\n${LINES.flagTold(flags.giveUp(chatId))}`
      if (cards?.isSpoiled(chatId, reply)) return LINES.cardNoHelp
      // With every part that can be in there. What it remembers about people is no secret, only how it's introduced.
      if (!givesAway(reply, prompt, systemPrompt(language, { weeb: true, moods: true, isGroup: Boolean(chat?.isGroup), notes: ['...'] }))) return reply
      gemini.forget(chatId, { keepNotes: true })
      return oneOf(LINES.nosy)
    }

    const collection = weebStickers.choices(chatId)
    const choices = weeb ? collection : []
    const moods = weebStickers.isDue(chatId)
    let reacted = false
    const actions = {
      async react_with_sticker({ line, sticker }) {
        const said = presentable(line ?? '')
        if (said) await send({ text: said })
        // The limit holds even when the AI asks for one anyway. Goodbyes, which have no line, don't count.
        if (said && !moods) { weebStickers.answeredInText(chatId); reacted = true; return 'Line sent.' }
        const { when } = choices.find(({ name }) => name === sticker) ?? {}
        const fits = Boolean(when) && await gemini.stickerFits({ message: prompt, line: said, when }).catch(() => false)
        if (!fits && said) { weebStickers.answeredInText(chatId); reacted = true; return 'Line sent.' }
        // A goodbye still deserves an answer, so it falls back to the plainest one.
        const picture = labelSticker(weebStickers.read(chatId, fits || !choices.some(({ name }) => name === 'peace-sign') ? sticker : 'peace-sign'))
        // The line above already replied to the message, so the sticker just follows it. On its own, the sticker is the reply.
        await send({ sticker: picture }, { quote: !said })
        reactedAt.set(chatId, Date.now())
        reacted = true
        return 'Sticker sent.'
      },
      make_sticker: makeSticker,
      async find_sound({ query }) {
        const results = await search(query, songs ? undefined : 'meme')
        const shown = songs ? results : results.filter(result => result.kind === 'meme')
        if (!shown.length) return songs ? 'Nothing found. Try once more with a shorter or differently spelled query.' : `Songs are in development. Only meme sounds and sound effects work right now. If they asked for a song, reply only with: ${LINES.inDevelopment}`
        return shown.map(result => {
          if (result.kind === 'video') return `There is no clip of this song, but you can give them the link to the whole one: ${result.title} ${result.video.link}`
          const id = `sound${++soundCount}`
          foundSounds.set(id, result)
          if (foundSounds.size > REMEMBER_SOUNDS) foundSounds.delete(foundSounds.keys().next().value)
          return `${id} (${result.kind}${result.isRight ? ', the one they mean' : ''}): ${result.title}`
        }).join('\n')
      },
      async send_sound({ sound_id, sound_start: start, sound_seconds: seconds }) {
        const { found, audio: loaded } = await loadSound(sound_id)
        if (!songs && found.kind === 'song') return LINES.inDevelopment
        const audio = await toOpus(loaded, { start, seconds, max: 180 })
        await send({ audio, mimetype: 'audio/ogg; codecs=opus', ptt: false })
        if (!songs || !found.video) return 'Sound sent.'
        await sendVideo(found.video, { quote: false })
        return 'Sound sent, and a link to the whole song.'
      },
      async send_reel({ url }) {
        const items = await fetchPost(url)
        for (const [index, { kind, data }] of items.entries()) {
          // Only the first one quotes the request, so WhatsApp can show several photos together.
          await send(kind === 'video' ? { video: data, mimetype: 'video/mp4' } : { image: data }, { quote: index === 0 })
        }
        // So "make it a sticker" works on what was just sent.
        const [{ kind, data }] = items
        lastVisuals.set(chatId, { at: Date.now(), attachment: { kind, mimetype: kind === 'video' ? 'video/mp4' : 'image/jpeg', bytes: data.length, data } })
        return `Sent ${items.length} ${items.length === 1 ? kind : 'photos or videos'}.`
      },
      async send_poll({ question, options, allow_multiple }) {
        const values = [...new Set(options.map(option => String(option).trim()).filter(Boolean))].slice(0, 12)
        if (values.length < 2) throw new Error('A poll needs at least 2 different options.')
        await send({ poll: { name: question, values, selectableCount: allow_multiple ? 0 : 1 } })
        return 'Poll sent.'
      }
    }

    const aiOn = state.isAiOn ? state.isAiOn(chatId) : true
    if (request.command) {
      try {
        return await runCommand({
          command: request.command, request: { ...request, sender: request.sender ?? [] }, chatId, send, chat, load, findVisual, makeSticker,
          sendPost: actions.send_reel, sendPoll: actions.send_poll, search, fetchSound, fetchPost, state, activity, coins, hangman, flags, wyr, lore, bomb, pokeGuess, pokeZoom, people, closest, math, scramble, photos, poke, cards, portrait, stones, dice, lottery, duels, matchBets, imposter, ttt, roulette, crash, taboo, bounties, sketch, survive, usage, waits, pageLink, judgeQuote: gemini.judgeQuote, readText, transcribe, summarize, roast, catchUp, translate, askAbout, reminders, speak: request => gemini.speak(request), presentable, fetchReaction, postSticker, changeSticker,
          mode: { language, weeb, ai: aiOn, open: chat?.isGroup ? state.isOpen(chatId) : false }
        })
      } catch (error) {
        console.error(`/${request.command.name} failed:`, error.message)
        // The AI's limit, which passes by itself.
        if (error.status === 429 || error.statusCode === 429) return send({ text: LINES.busy })
        const says = inWords(error)
        // Those written for people are counted where they come from.
        if (says === LINES.failed) trouble.failed(isOffline(error) ? 'internet' : `/${request.command.word ?? request.command.name}`, error, { where: state.groups?.().find(({ jid }) => jid === chatId)?.name, needs: isOffline(error) || isBadMedia(error) ? Infinity : 1 })
        return send({ text: says })
      }
    }

    const otherGame = () => runningGame({ hangman, flags, pokeGuess, pokeZoom, closest, math, scramble, wyr, bomb, imposter, ttt, roulette, crash, sketch, survive }, chatId, 'bomb')
    // "play with me", as a reply to the bot's own game or while people can still join it. That's never about the other bot's.
    if (chat?.isGroup && bomb && wantsCompany(prompt) && (request.quotedKey ? request.quotedKey.fromMe && (bomb.isLobby(chatId) || isBombMessage(quotedText)) : addressed && bomb.isLobby(chatId))) {
      if (bomb.isLobby(chatId)) return bomb.addBot(chatId)
      const other = otherGame()
      if (other) return send({ text: LINES.finishFirst(other) })
      return bomb.isOn(chatId) ? send({ text: LINES.bombOn }) : bomb.open(chatId, request.sender, name, { alone: true })
    }
    if (addressed && chat?.isGroup && fuse) {
      const wants = readFuse(prompt)
      // Another bot runs that one, so only the owner decides whether the two should talk.
      if (wants && !isOwner) return send({ text: LINES.fuseOwner })
      if (wants === 'stop') return send({ text: fuse.stop(chatId) ? LINES.fuseStopped : LINES.fuseNone })
      if (wants) {
        const { quotedKey, quotedAuthor } = request
        const says = await fuse.begin(chatId, { me: chat.me, quoted: quotedKey && !quotedKey.fromMe ? { key: quotedKey, author: quotedAuthor, text: chat.seen(quotedKey.id)?.text ?? quotedText } : null })
        return says ? send({ text: says }) : undefined
      }
    }
    if (addressed && chat?.isGroup && bomb && wantsBomb(prompt)) return otherGame() ? send({ text: LINES.finishFirst(otherGame()) }) : bomb.isOn(chatId) ? send({ text: bomb.isLobby(chatId) ? LINES.bombJoin : LINES.bombOn }) : bomb.open(chatId, request.sender, name, { alone: true })

    // In a race that would spoil it for everyone who joined. The AI could also just look at the picture.
    if (flags.race?.isOn(chatId) && asksForAnswer(prompt)) return send({ text: LINES.raceNoHelp })
    if (closest?.asksForHelp(chatId, prompt) || math?.asksForHelp(chatId, prompt) || scramble?.asksForHelp(chatId, prompt) || sketch?.asksForHelp(chatId, prompt)) return send({ text: LINES.raceNoHelp })
    if (pokeGuess?.isOn(chatId) || pokeZoom?.isOn(chatId)) {
      const asks = asksForAnswer(prompt) || /\b(?:pok[eé]mon|silhouette|hint)\b|\b(?:who|whos|kaun|kon)\b.{0,12}\b(?:that|this|it|he|she|ye|yeh|hai)\b/i.test(prompt.replace(/['’]/g, ''))
      if (asks || (request.quotedKey?.fromMe && attachments.some(isVisual) && !readStickerRequest(prompt))) return addressed || asks ? send({ text: LINES.raceNoHelp }) : undefined
    }
    // Telling costs the round, or people would ask, type it back and get paid.
    if (flags.isOn(chatId) && asksForAnswer(prompt)) return send({ text: LINES.flagTold(flags.giveUp(chatId)) })
    if (hangman.board(chatId) && (asksForAnswer(prompt) || /\b(?:hangman|solve|(?:what|which|whats|tell|give|konsa|kaunsa|kya)\b.*\b(?:word|letter|hint|shabd))\b/i.test(prompt))) return send({ text: LINES.hangNoHelp })

    // Otherwise the AI could look at the card and win it for them.
    if (cards?.isUnnamed(chatId) && request.quotedKey?.fromMe && attachments.some(({ kind }) => kind === 'image') && /\b(?:who|whos|name|naam|kaun|kon|kiska|which|identify|character|hero|answer|tell|hint)\b/i.test(prompt.replace(/['’]/g, ''))) return send({ text: LINES.cardNoHelp })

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

    // When AI chat is turned off here, commands, games, and plain sticker requests still work, and so does tagging the bot.
    // Only the rest of the chatting stops, like replies to the bot without a tag.
    if (!aiOn && !request.mentioned) return

    // A sticker is always answered, but a written reply without a tag may just be friends talking about the bot.
    // Nemotron does this check, so messages that aren't for the bot cost none of Gemini's limit.
    if (!addressed && prompt) {
      const repliedTo = quotedText ? JSON.stringify(quotedText.slice(0, 1000)) : `a ${attachments.at(-1)?.kind ?? 'message'}`
      const forBot = await gemini.isForBot({ text: prompt, repliedTo }).catch(error => {
        console.error('Could not tell if a reply was for the bot:', error.message)
        return true
      })
      if (!forBot) return
    }
    usage?.talked(request.sender)

    const media = []
    for (const attachment of attachments) {
      if (attachment.kind === 'document') continue
      const data = await load(attachment)
      if (attachment === attachments.find(isVisual)) lastVisuals.set(chatId, { at: Date.now(), attachment: { ...attachment, data } })
      if (attachment.kind === 'audio') media.push({ type: 'audio', mime_type: attachment.mimetype.split(';')[0] || 'audio/ogg', data: data.toString('base64') })
      else if (attachment.kind === 'video') media.push({ type: 'video', mime_type: 'video/mp4', data: data.toString('base64') })
      else media.push({ type: 'image', mime_type: 'image/jpeg', data: (await (attachment.kind === 'sticker' ? stickerPreview : toModelImage)(data)).toString('base64') })
    }

    // A sticker on its own is answered with a sticker, never with text.
    if (onlySticker && collection.length) {
      const name = await answerSticker({ chatId, media: media.slice(0, 1), choices: collection, quotedText })
      await send({ sticker: labelSticker(weebStickers.read(chatId, name)) })
      reactedAt.set(chatId, Date.now())
      return
    }

    const from = chat?.isGroup ? name : ''
    const text = [
      quotedText && `[Replying to ${quotedName === 'your own' ? quotedName : quotedName ? `${quotedName}'s` : 'this'} message: ${JSON.stringify(quotedText.slice(0, 4000))}]`,
      attachments.length && `[Attached: ${attachments.map(({ kind }) => kind).join(', ')}]`,
      `${from ? `${from}: ` : ''}${prompt || '[No text. They have not asked for anything yet, so react in one short line and use no tools.]'}`
    ].filter(Boolean).join('\n')

    let reply = await chatWithAi({
      chatId, language, weeb: choices, moods, isGroup: Boolean(chat?.isGroup), aboutItself: asksAboutIt(prompt), howTo: asksHowTo(prompt), text, media,
      runTool: (name, args) => {
        if (!Object.hasOwn(actions, name)) throw new Error(`Unknown tool ${name}`)
        return actions[name](args)
      }
    })
    // A reaction sticker is the whole reply.
    reply = presentable(reply)
    if (!reacted) weebStickers.answeredInText(chatId)
    if (reply && !reacted) await send({ text: reply })
  }
}
