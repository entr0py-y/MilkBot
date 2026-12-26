import { GoogleGenAI } from '@google/genai'
import { config } from './config.js'
import { askNvidia, hasMedia } from './nvidia.js'
import { systemPrompt } from './voice.js'

const MAX_ROUNDS = 5
// Only the last few exchanges go back to Gemini. Fewer means cheaper, faster replies.
const MAX_TURNS = 4
const MODEL_TIMEOUT = 10_000

const trimFields = {
  sound_start: { type: 'number', description: 'Second to start the sound from. Only if they name a time.' },
  sound_part: { type: 'string', description: 'For songs: which part they want, e.g. "the chorus" or the lyrics they quoted. Leave out if they did not say.' },
  sound_seconds: { type: 'number', description: 'How long the sound should be. Only if asked. 10 at most on stickers.' }
}

// These only fetch information, so the model needs another turn to use it.
// Songs and stickers with extras need several careful steps, which Gemini does better than Nemotron.
const NEEDS_GEMINI = /sticker|stiker|\b(?:sounds?|songs?|audio|music|gaa?na|laga\w*|add)\b/i

const LOOKUPS = new Set(['find_sound'])

const TOOLS = [
  {
    type: 'function',
    name: 'find_sound',
    description: 'Search online for a real song (30 second preview), meme sound or sound effect. Returns results with ids to use as sound_id in make_sticker or send_sound. Only when the current message clearly asks for a song, meme sound or effect.',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Short: the song name plus artist if known, or the meme name, e.g. "vine boom".' } },
      required: ['query']
    }
  },
  {
    type: 'function',
    name: 'make_sticker',
    description: 'Turn the picture, GIF, video or sticker the user sent or replied to into a WhatsApp sticker, optionally with sound, and send it. It uses their media exactly as it is. It cannot draw new pictures.',
    parameters: {
      type: 'object',
      properties: {
        source: { type: 'string', enum: ['attached', 'last_sticker'], description: 'attached: the media in this message, the one it replies to, or else the last picture, GIF or video sent to you in the past few minutes. last_sticker: the sticker you last sent in this chat.' },
        caption: { type: 'string', description: 'Words to print on the sticker. Only when the user asks for text on it. No emojis, they cannot be printed.' },
        sound: { type: 'string', enum: ['none', 'attached', 'found'], description: 'none unless THIS message clearly asks for sound, a song or audio. An earlier sticker having sound does not count. found: a song, meme sound or effect from find_sound, needs sound_id. attached: use the audio or video sound the user sent or replied to.' },
        sound_id: { type: 'string', description: 'For sound=found: the id from find_sound.' },
        ...trimFields,
      },
      required: ['source', 'sound']
    }
  },
  {
    type: 'function',
    name: 'send_sound',
    description: 'Send a sound from find_sound as a playable audio message, only when the current message clearly asks for the sound itself and not a sticker.',
    parameters: { type: 'object', properties: { sound_id: { type: 'string' }, ...trimFields }, required: ['sound_id'] }
  },
  {
    type: 'function',
    name: 'send_reel',
    description: 'Download a video from a public link (Instagram reel, YouTube Shorts, YouTube video, or similar) up to 2 minutes long, and send it. Only when they ask for it to be downloaded or sent.',
    parameters: { type: 'object', properties: { url: { type: 'string', description: 'The video link, exactly as it was sent, from this message, the one it replies to, or earlier in the chat.' } }, required: ['url'] }
  },
  {
    type: 'function',
    name: 'send_poll',
    description: 'Send a WhatsApp poll.',
    parameters: {
      type: 'object',
      properties: {
        question: { type: 'string' },
        options: { type: 'array', items: { type: 'string' }, description: '2 to 12 different options.' },
        allow_multiple: { type: 'boolean' }
      },
      required: ['question', 'options']
    }
  }
]

const weebTool = choices => ({
  type: 'function',
  name: 'react_with_sticker',
  description: `Reply with one of your stickers instead of text. Only when they are wrapping up the conversation, or when all you would say is that you agree, and only if a sticker matches what they actually said. Match the topic first (exams, food, bath, sleep), then the feeling. If none really fits, answer in text.\nStickers:\n${choices.map(({ name, when }) => `${name}: ${when}`).join('\n')}`,
  parameters: {
    type: 'object',
    properties: { sticker: { type: 'string', enum: choices.map(({ name }) => name) } },
    required: ['sticker']
  }
})

export function createGemini(client = new GoogleGenAI({
  apiKey: config.apiKey,
  httpOptions: { apiVersion: 'v1beta', timeout: 90_000 }
}), slowAfter = 4000, backup = askNvidia, histories = new Map()) {
  const tools = config.googleSearch ? [{ type: 'google_search' }, ...TOOLS] : TOOLS

  /** Asks the first model, and brings in the next one when it fails or is slow. The first answer wins. */
  function askModel(request, nvidiaFirst = false) {
    const isNvidia = model => model.startsWith('nvidia/')
    const models = config.models.chat.filter(model => !isNvidia(model) || !hasMedia(request))
    if (nvidiaFirst) models.sort((a, b) => isNvidia(b) - isNvidia(a))
    let running = 0
    return new Promise((resolve, reject) => {
      let timer
      const next = () => {
        clearTimeout(timer)
        const model = models.shift()
        if (!model) return
        running++
        // Plain text normally takes a second, so a stall shows early. Pictures and songs get more time.
        if (models.length) timer = setTimeout(next, nvidiaFirst ? slowAfter / 2 : slowAfter)
        const answering = isNvidia(model)
          ? backup(request, { model, timeout: MODEL_TIMEOUT })
          : client.interactions.create({ ...request, model }, { timeout: MODEL_TIMEOUT, maxRetries: 0 })
        answering.then(answer => {
          clearTimeout(timer)
          models.length = 0
          resolve(answer)
        }, error => {
          running--
          const status = error.status ?? error.statusCode
          // A rejected request fails the same way on every model. Overload, limits and timeouts don't.
          if (status && status < 500 && status !== 429 && status !== 408 && !isNvidia(model)) {
            clearTimeout(timer)
            models.length = 0
            return reject(error)
          }
          console.error(`${model} is not answering (${status ?? error.name}).`)
          if (models.length) next()
          else if (!running) reject(error)
        })
      }
      next()
    })
  }

  return {
    /** Listens to a song clip and returns the second where the wanted part starts. */
    async findPart({ audio, title, part, length }) {
      const interaction = await askModel({
        store: false,
        input: [
          { type: 'audio', mime_type: 'audio/ogg', data: audio.toString('base64') },
          { type: 'text', text: `This is a clip of "${title}". A ${length} second piece of it goes on a sticker. Find where this part starts: ${part || 'the most famous, catchiest part, preferably the start of its best known lyric line'}. Start right before the first word so nothing is cut off. Answer with the start in seconds from the beginning of the clip.` }
        ],
        response_format: {
          type: 'text', mime_type: 'application/json',
          schema: { type: 'object', properties: { start_seconds: { type: 'number' } }, required: ['start_seconds'] }
        },
        generation_config: { thinking_level: 'low' }
      })
      return Number(JSON.parse(interaction.output_text).start_seconds)
    },

    /** Whether an untagged reply in a group is meant for the bot, and not just about it. When unsure, it is. */
    async isForBot({ text, repliedTo }) {
      const interaction = await askModel({
        store: false,
        system_instruction: `You judge messages in a WhatsApp group of Indian friends who write English, Hindi and Hinglish. The group has a bot that chats like a friend. Someone replied to one of the bot's messages without tagging it. Usually a reply is part of the conversation with the bot, so for_bot is normally true.

for_bot is true for anything the bot could naturally answer:
- requests and questions: "make it a sticker", "send another", "why", "and capital of chile?"
- answers, opinions and comebacks to what it said: "nah coffee is better", "your taste is worse", "tu pagal hai kya", "me too", "ok but why", "true", "thanks"
- a reaction to something it SAID: "lmao", "😂😂", "bruh", "damn"

for_bot is false only when it is clearly not said to the bot:
- talking about the bot to the others, in third person: "full discord type bot hai", "this bot is crazy", "kitna fast reply karta hai", "isko kaun laya", "ye sabko roast kar raha hai"
- said to another person, often by name: "Rahul ye tu hai kya", "bhai dekh ye"
- asking friends about people or places in a photo or video: "ye kaun hai", "ye kaha hai"
- only a reaction to a video, photo or sticker it sent: "lmao", "nice", "op"
If you can't tell, it is true.`,
        input: `The bot had sent: ${repliedTo}\nThe reply: ${JSON.stringify(text.slice(0, 1000))}`,
        response_format: {
          type: 'text', mime_type: 'application/json',
          schema: { type: 'object', properties: { for_bot: { type: 'boolean' } }, required: ['for_bot'] }
        },
        generation_config: { thinking_level: 'low' }
      }, true)
      return JSON.parse(interaction.output_text).for_bot !== false
    },

    /** Chooses the sticker that best answers a sticker someone sent. Always returns one of `choices`. */
    async answerSticker({ chatId, media, choices, quotedText }) {
      const history = histories.get(chatId) ?? []
      const interaction = await askModel({
        store: false,
        system_instruction: `You are chatting with friends on WhatsApp by trading stickers. Someone just sent you a sticker. Work out what it says: the feeling, any words on it, and what it means after the last messages. Then pick the one sticker from your collection that a funny friend would send back. Usually that is a reaction to it, like laughing at something funny, blushing at flirting, being offended by an insult, or comforting someone sad. Matching the same mood works too. An animated sticker is shown as three frames.\nYour stickers:\n${choices.map(({ name, when }) => `${name}: ${when}`).join('\n')}`,
        input: [
          // Only what was said. Earlier tool calls would need their tools declared again.
          ...history.flat().filter(({ type }) => type === 'user_input' || type === 'model_output'),
          { type: 'user_input', content: [...media, { type: 'text', text: quotedText ? `They sent this sticker as a reply to: ${JSON.stringify(quotedText.slice(0, 500))}` : 'They sent this sticker.' }] }
        ],
        response_format: {
          type: 'text', mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              meaning: { type: 'string', description: 'What their sticker says, in under 12 words.' },
              sticker: { type: 'string', enum: choices.map(({ name }) => name) }
            },
            required: ['meaning', 'sticker']
          }
        },
        generation_config: { thinking_level: 'low' }
      })
      const { meaning, sticker } = JSON.parse(interaction.output_text)
      if (!choices.some(({ name }) => name === sticker)) throw new Error('Gemini picked a sticker that does not exist.')
      const turn = [{ type: 'user_input', content: [{ type: 'text', text: `[They sent a sticker: ${meaning}. You answered it with a sticker.]` }] }]
      histories.set(chatId, [...history, turn].slice(-MAX_TURNS))
      return sticker
    },

    /**
     * Runs one turn. `runTool(name, args)` performs an action and returns a short result.
     * `about` is what the person wrote, without labels. `proceed` may be a promise that says whether to answer at all.
     */
    async chat({ chatId, language, weeb, isGroup = false, text, about = text, proceed = true, media, runTool }) {
      const history = histories.get(chatId) ?? []
      const turn = [{ type: 'user_input', content: [...media, { type: 'text', text }] }]
      let reply = ''
      let usedNvidia = false

      for (let round = 0; round < MAX_ROUNDS; round++) {
        const interaction = await askModel({
          // Chats are not kept on Google's side for later retrieval, so the history is sent each time.
          store: false,
          system_instruction: systemPrompt(language, Boolean(weeb?.length), isGroup),
          input: [...history.flat(), ...turn],
          tools: weeb?.length ? [...tools, weebTool(weeb)] : tools,
          generation_config: { thinking_level: 'low' }
          // A turn that Nemotron started stays with it: Gemini rejects tool calls it didn't make itself.
        }, usedNvidia || !NEEDS_GEMINI.test(about))
        usedNvidia ||= Boolean(interaction.backup)
        // The answer may be ready before it's clear that it's wanted. Nothing is done or remembered until then.
        if (!await proceed) return ''
        turn.push(...interaction.steps)
        const calls = interaction.steps.filter(step => step.type === 'function_call')
        reply = interaction.output_text?.trim() ?? ''
        if (!calls.length) break

        let failed = false
        for (const call of calls) {
          let result
          try {
            result = await runTool(call.name, call.arguments ?? {})
          } catch (error) {
            console.error(`${call.name} failed:`, error.message)
            result = `Failed: ${error.message}`
            failed = true
          }
          turn.push({ type: 'function_result', name: call.name, call_id: call.id, result: [{ type: 'text', text: result }] })
        }
        // The user already has what they asked for, so only a failure needs another answer.
        if (!failed && !calls.some(call => LOOKUPS.has(call.name))) break
      }

      // Media is dropped from history: it is large, and later turns can reply to it again.
      turn[0] = { type: 'user_input', content: [{ type: 'text', text }] }
      const done = turn.filter(({ type }) => type === 'function_call').map(({ name }) => name)
      // For the same reason, Nemotron's tool calls are remembered as a note.
      if (usedNvidia && done.length) turn.splice(0, turn.length, { type: 'user_input', content: [{ type: 'text', text: `${text}\n[You already did this, using ${done.join(', ')}.]` }] })
      histories.set(chatId, [...history, turn].slice(-MAX_TURNS))
      return reply
    },

    /** Remembers something that happened without the AI, so follow-ups make sense. */
    note(chatId, text) {
      histories.set(chatId, [...(histories.get(chatId) ?? []), [{ type: 'user_input', content: [{ type: 'text', text }] }]].slice(-MAX_TURNS))
    },

    forget: chatId => histories.delete(chatId)
  }
}
