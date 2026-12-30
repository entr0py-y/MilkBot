import assert from 'node:assert/strict'
import test from 'node:test'
import sharp from 'sharp'
import { createBot } from '../src/bot.js'
import { readCommand, runCommand } from '../src/commands.js'
import { createGemini } from '../src/gemini.js'
import { makePdf } from '../src/pdf.js'
import { readTranslation } from '../src/translate.js'
import { LINES } from '../src/voice.js'
import { readPlace, weatherIn } from '../src/weather.js'

const current = { temperature_2m: 12.1, apparent_temperature: -0.3, weather_code: 0, is_day: 1 }
const daily = { weather_code: [3, 61], temperature_2m_max: [15.8, 16.6], temperature_2m_min: [6.1, 7.2], precipitation_probability_max: [0, 40] }

test('/weather gives now, today and tomorrow, with the air when that is known', async () => {
  const asked = []
  const get = air => async url => {
    asked.push(url)
    if (url.includes('geocoding')) return url.endsWith('nowhere') ? {} : { results: [{ name: 'Delhi', country: 'India', latitude: 28.6, longitude: 77.2 }] }
    if (url.includes('air-quality')) { if (!air) throw new Error('down'); return { current: { us_aqi: air } } }
    return { current, daily }
  }
  assert.equal(await weatherIn('Testpur', get(154)), '☀️ *Delhi, India*\n*now* 12°, feels like 0°, clear\n*today* 6° to 16°, cloudy\n*tomorrow* 7° to 17°, rain, 40% chance of rain\n*air* 154 us aqi, unhealthy')
  assert.doesNotMatch(await weatherIn('testpur', get(0)), /aqi/)
  assert.equal(asked.filter(url => url.includes('geocoding')).length, 1)
  assert.equal(await weatherIn('nowhere', get(1)), null)
  assert.deepEqual(['in delhi today', 'new delhi, india?', ' '].map(readPlace), ['delhi', 'new delhi, india', ''])

  const run = async (text, weather) => { let said; await runCommand({ command: readCommand(text), request: { sender: ['1@lid'], attachments: [], quotedText: '' }, chatId: 'g', chat: { isGroup: true }, send: async ({ text }) => { said = text }, weather }); return said }
  assert.equal(await run('/weather'), LINES.weatherHow)
  assert.equal(await run('/weather xyz', async () => null), LINES.weatherNone('xyz'))
  assert.equal(await run('/weather xyz', async () => { throw new Error('503') }), LINES.weatherDown)
})

test('/translate knows a language from the words to translate', () => {
  assert.deepEqual(readTranslation(''), { to: '', text: '' })
  assert.deepEqual(readTranslation('spanish'), { to: 'spanish', text: '' })
  assert.deepEqual(readTranslation('to Hindi: how are you'), { to: 'hindi', text: 'how are you' })
  assert.deepEqual(readTranslation('how are you in french?'), { to: 'french', text: 'how are you' })
  assert.deepEqual(readTranslation('kya kar raha hai'), { to: '', text: 'kya kar raha hai' })
  assert.deepEqual(readTranslation('i live in delhi'), { to: '', text: 'i live in delhi' })
})

/** Sends one command through the whole bot, with an AI that only takes notes. */
async function ask(prompt, { attachments = [], quotedText = '', answer = 'ok' } = {}) {
  const asked = [], sent = []
  const gemini = createGemini({ interactions: { create: async (request, options) => { asked.push({ ...request, options }); if (answer instanceof Error) throw answer; return { output_text: answer } } } })
  const handle = createBot({ gemini, state: { isOpen: () => true } })
  await handle({ chatId: 'g', chat: { isGroup: true }, request: { prompt, command: readCommand(prompt), isOwner: true, sender: ['1@lid'], quotedText, attachments }, send: async content => { sent.push(content) }, download: async item => item.data })
  return { asked, text: sent[0]?.text }
}

test('/translate sends the message it replies to, and nothing else', async () => {
  assert.equal((await ask('/translate')).text, LINES.translateHow)
  const { asked, text } = await ask('/translate spanish', { quotedText: 'good night', answer: 'buenas noches' })
  assert.equal(text, 'buenas noches')
  assert.match(asked[0].system_instruction, /into spanish/)
  assert.match(asked[0].input, /good night/)
  assert.equal((await ask('/translate', { quotedText: 'x'.repeat(3001) })).text, LINES.translateLong(3000))
})

test('/ask reads a photo, a pdf or a message', async () => {
  const photo = await sharp({ create: { width: 60, height: 60, channels: 3, background: '#fff' } }).jpeg().toBuffer(), pdf = await makePdf([() => photo], 'notes')
  const image = { kind: 'image', mimetype: 'image/jpeg', bytes: photo.length, data: photo }, document = { kind: 'document', mimetype: 'application/pdf', fileName: 'notes.pdf', bytes: pdf.length, data: pdf }
  assert.equal((await ask('/ask capital of peru')).text, LINES.askHow)

  const about = await ask('/ask whats on page 3', { attachments: [document], answer: '## Page 3\n**Maths** homework' })
  assert.equal(about.text, '*Page 3*\n*Maths* homework')
  assert.deepEqual(about.asked[0].input.map(({ type }) => type), ['document', 'text'])
  assert.match(about.asked[0].input[1].text, /whats on page 3/)
  // A pdf takes longer to read than a message.
  assert.ok(about.asked[0].options.timeout > 10_000)
  assert.equal((await ask('/ask', { attachments: [image] })).asked[0].input[0].type, 'image')
  assert.match((await ask('/ask is this true', { quotedText: 'the moon is cheese' })).asked[0].input[0].text, /moon is cheese/)

  assert.match((await ask('/ask x', { attachments: [{ ...document, bytes: 13_000_000 }] })).text, /too big/)
  assert.equal((await ask('/ask x', { attachments: [{ ...document, data: Buffer.from('%PDF-1.4 /Encrypt 5 0 R') }] })).text, LINES.askLocked)
  assert.equal((await ask('/ask x', { attachments: [document], answer: Object.assign(new Error('bad'), { status: 400 }) })).text, LINES.askCant)
})
