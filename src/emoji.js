import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { DATA_DIR } from './config.js'

const SOURCE = 'https://cdn.jsdelivr.net/gh/jdecked/twemoji@15.1.0/assets/svg/'
const ONE = /^\p{RGI_Emoji}$/v
const letters = new Intl.Segmenter('en', { granularity: 'grapheme' })

/** Splits a text into what people see as single letters, so a family or a flag stays one emoji. */
export const graphemes = text => [...letters.segment(text)].map(({ segment }) => segment)
/** Hearts and the like count even when they're typed in their plain form, because WhatsApp shows them in colour too. */
export const isEmoji = letter => ONE.test(letter) || (/^\p{Extended_Pictographic}/u.test(letter) && !/^[©®™]/u.test(letter))

const nameOf = (letter, keep) => [...letter].map(part => part.codePointAt(0).toString(16)).filter(code => keep || code !== 'fe0f').join('-')

/** Emoji drawings from Twemoji. Each is fetched once and then kept on this device. They are 36 by 36. */
export function createEmoji({ dir = path.join(DATA_DIR, 'emoji'), get = fetch } = {}) {
  async function draw(letter) {
    // The files leave out the "show in colour" mark, except in emojis that are joined together.
    for (const name of new Set([nameOf(letter, letter.includes('\u200d')), nameOf(letter, false), nameOf(letter, true)])) {
      const file = path.join(dir, `${name}.svg`)
      let drawing = existsSync(file) ? readFileSync(file, 'utf8') : null
      if (!drawing) {
        const response = await get(`${SOURCE}${name}.svg`, { signal: AbortSignal.timeout(8000) })
        if (response.status === 404) continue
        if (!response.ok) throw new Error(`answered ${response.status}`)
        drawing = await response.text()
        if (!drawing.startsWith('<svg') || drawing.length > 60_000) throw new Error('is no drawing')
        mkdirSync(dir, { recursive: true })
        writeFileSync(file, drawing)
      }
      return drawing.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')
    }
    throw new Error('does not exist')
  }
  /** The drawings for these emojis, by emoji. Fails when one is missing, because a message without it would be a different message. */
  return async function load(list) {
    const wanted = [...new Set(list)]
    return new Map(await Promise.all(wanted.map(async letter => [letter, await draw(letter).catch(error => { throw Object.assign(new Error(`Emoji ${error.message}`), { emoji: true }) })])))
  }
}
