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

const TOOLS = [
  {
    type: 'function',
    name: 'make_sticker',
    description: 'Turn the picture, GIF, video or sticker the user sent or replied to into a WhatsApp sticker, optionally with sound, and send it. It uses their media exactly as it is. It cannot draw new pictures.',
    parameters: {
      type: 'object',
      properties: {
        source: { type: 'string', enum: ['attached', 'last_sticker'], description: 'attached: the media in this message, the one it replies to, or else the last picture, GIF or video sent to you in the past few minutes. last_sticker: the sticker you last sent in this chat.' },
        caption: { type: 'string', description: 'Words to print on the sticker. Only when the user asks for text on it. No emojis, they cannot be printed.' },
        sound: { type: 'string', enum: ['none', 'speech', 'attached'], description: 'none unless the user asks for sound. speech: say speech_text aloud. attached: use the voice note, audio or video sound the user sent or replied to.' },
        speech_text: { type: 'string', description: 'For sound=speech: exactly the words the user wants, in their language.' },
        ...speechFields
      },
      required: ['source', 'sound']
    }
  },
  {
    type: 'function',
    name: 'send_voice_note',
    description: 'Say something aloud as a WhatsApp voice note.',
    parameters: { type: 'object', properties: { text: { type: 'string' }, ...speechFields }, required: ['text'] }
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

    /** Runs one turn. `runTool(name, args)` performs an action and returns a short result. */
    async chat({ chatId, text, media, runTool }) {
      const history = histories.get(chatId) ?? []
      const turn = [{ type: 'user_input', content: [...media, { type: 'text', text }] }]
      let reply = ''

      for (let round = 0; round < MAX_ROUNDS; round++) {
        const interaction = await askModel({
          // Chats are not kept on Google's side for later retrieval, so the history is sent each time.
          store: false,
          system_instruction: systemPrompt(),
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
        if (!failed) break
      }

      // Media is dropped from history: it is large, and later turns can reply to it again.
      turn[0] = { type: 'user_input', content: [{ type: 'text', text }] }
      histories.set(chatId, [...history, turn].slice(-MAX_TURNS))
      return reply
    },

    forget: chatId => histories.delete(chatId)
  }
}
