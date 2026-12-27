import { existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const envFile = path.join(ROOT, '.env')
if (existsSync(envFile)) process.loadEnvFile(envFile)

const digits = value => (value ?? '').replace(/\D/g, '')

export const DATA_DIR = path.join(ROOT, 'data')
mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 })

export const config = {
  apiKey: process.env.GEMINI_API_KEY ?? '',
  nvidiaKey: process.env.NVIDIA_API_KEY ?? '',
  botNumber: digits(process.env.BOT_NUMBER),
  ownerNumber: digits(process.env.OWNER_NUMBER),
  // Shown when someone taps a sticker, as "pack • maker".
  sticker: { pack: process.env.STICKER_PACK || 'silk pi', maker: process.env.STICKER_MAKER || 'original sin' },
  musicCountry: process.env.MUSIC_COUNTRY || 'IN',
  googleSearch: process.env.GOOGLE_SEARCH === 'on',
  // Whether /song, and /flac and /alac with a name, send songs. Until then they say that it's in development.
  songs: process.env.SONGS === 'on',
  models: {
    // Tried in order. Flash-Lite answers in about a second on a free key; the bigger models often stall there.
    // Nemotron is faster and has more room, but sounds stiff in chat. So it is the backup, and judges who a reply is for.
    chat: ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', ...(process.env.NVIDIA_API_KEY ? ['nvidia/nemotron-3.5-super-vl-120b-a12b'] : []), 'gemini-4-hydrogen']
  }
}
