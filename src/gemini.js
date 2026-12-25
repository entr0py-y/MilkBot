import { GoogleGenAI } from '@google/genai'
import { config } from './config.js'
import { systemPrompt } from './voice.js'

const VOICES = ['Puck', 'Kore', 'Charon', 'Fenrir', 'Leda', 'Zephyr', 'Orus', 'Aoede', 'Enceladus', 'Umbriel']
const MAX_ROUNDS = 5
const MAX_TURNS = 8
const MODEL_TIMEOUT = 10_000

const speechFields = {
  voice: { type: 'string', enum: VOICES, description: 'Puck upbeat, Kore firm, Charon informative, Fenrir excitable, Leda youthful, Zephyr bright, Orus firm, Aoede breezy, Enceladus breathy, Umbriel easy-going.' },
  style: { type: 'string', description: 'How to say it, e.g. "angry, shouting" or "whispering".' }
}

const trimFields = {
  sound_start: { type: 'number', description: 'Second to start the sound from. Only if they name a time.' },
  sound_part: { type: 'string', description: 'For songs: which part they want, e.g. "the chorus" or the lyrics they quoted. Leave out if they did not say.' },
  sound_seconds: { type: 'number', description: 'How long the sound should be. Only if asked. 10 at most on stickers.' }
}

// These only fetch information, so the model needs another turn to use it.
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
        sound: { type: 'string', enum: ['none', 'speech', 'attached', 'found'], description: 'none unless THIS message clearly asks for sound, a song, a voice or audio. An earlier sticker having sound does not count. found: a song, meme sound or effect from find_sound, needs sound_id. speech: say speech_text aloud. attached: use the voice note, audio or video sound the user sent or replied to.' },
        speech_text: { type: 'string', description: 'For sound=speech: exactly the words the user wants, in their language.' },
        sound_id: { type: 'string', description: 'For sound=found: the id from find_sound.' },
        ...trimFields,
        ...speechFields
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
    name: 'send_voice_note',
    description: 'Say something aloud as a WhatsApp voice note. Only when the current message clearly asks for a voice note or for you to say something aloud. Otherwise reply in text.',
    parameters: { type: 'object', properties: { text: { type: 'string' }, ...speechFields }, required: ['text'] }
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

export function createGemini(client = new GoogleGenAI({
  apiKey: config.apiKey,
  // Speech is only available in v1beta.
  httpOptions: { apiVersion: 'v1beta', timeout: 90_000 }
})) {
  const tools = config.googleSearch ? [{ type: 'google_search' }, ...TOOLS] : TOOLS
  const histories = new Map()

  async function askModel(request) {
    let failure
    for (const model of config.models.chat) {
      try {
        return await client.interactions.create({ ...request, model }, { timeout: MODEL_TIMEOUT, maxRetries: 0 })
      } catch (error) {
        const status = error.status ?? error.statusCode
        // A rejected request fails the same way on every model. Overload, limits and timeouts don't.
        if (status && status < 500 && status !== 429 && status !== 408) throw error
        console.error(`${model} is not answering (${status ?? error.name}), trying the next model.`)
        failure = error
      }
    }
    throw failure
  }

  return {
    async speak({ text, voice, style }) {
      const interaction = await client.interactions.create({
        model: config.models.speech,
        store: false,
        input: [{
          type: 'user_input',
          content: [{ type: 'text', text, ...(style && { annotations: [{ type: 'speech_metadata', style }] }) }]
        }],
        response_format: { type: 'audio' },
        generation_config: { speech_config: [{ voice: VOICES.includes(voice) ? voice : 'Puck' }] }
      })
      if (!interaction.output_audio?.data) throw new Error('Gemini returned no speech.')
      return Buffer.from(interaction.output_audio.data, 'base64')
    },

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

    /** Runs one turn. `runTool(name, args)` performs an action and returns a short result. */
    async chat({ chatId, language, text, media, runTool }) {
      const history = histories.get(chatId) ?? []
      const turn = [{ type: 'user_input', content: [...media, { type: 'text', text }] }]
      let reply = ''

      for (let round = 0; round < MAX_ROUNDS; round++) {
        const interaction = await askModel({
          // Chats are not kept on Google's side for later retrieval, so the history is sent each time.
          store: false,
          system_instruction: systemPrompt(language),
          input: [...history.flat(), ...turn],
          tools,
          generation_config: { thinking_level: 'low' }
        })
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
      histories.set(chatId, [...history, turn].slice(-MAX_TURNS))
      return reply
    },

    forget: chatId => histories.delete(chatId)
  }
}
