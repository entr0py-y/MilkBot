import assert from 'node:assert/strict'
import test from 'node:test'
import sharp from 'sharp'
import { createBot } from '../src/bot.js'
import { readCommand } from '../src/commands.js'
import { renderRulesCard } from '../src/rulecard.js'
import { help, isGamePage } from '../src/voice.js'

const GAMES = ['hangman', 'flag', 'pokeguess', 'zoom', 'closest', 'math', 'scramble', 'wyr', 'bet', 'dice', 'rob', 'daily', 'bomb', 'imposter', 'ttt', 'penalty', 'horse', 'roulette', 'crash', 'taboo', 'bounty', 'draw', 'survive', 'poke', 'loan', 'items', 'job']

test('every game has a rules picture, taller when there is more to read', async () => {
  const sizes = {}
  for (const game of GAMES) {
    const { format, width, height } = await sharp(await renderRulesCard(help(false, game))).metadata()
    assert.deepEqual([format, width], ['jpeg', 1080], game)
    sizes[game] = height
  }
  assert.ok(sizes.poke > sizes.hangman && sizes.hangman > 600)
  // The sticker in the corner is a drawn emoji, and without one the card is still whole.
  const load = async list => new Map(list.map(letter => [letter, '<circle cx="18" cy="18" r="18" fill="#f00"/>']))
  const [withSticker, without] = await Promise.all([renderRulesCard(help(false, 'dice'), { load }), renderRulesCard(help(false, 'dice'), { load: async () => { throw new Error('offline') } })])
  assert.ok(!withSticker.equals(without))
})

test('/help with a game sends its picture with the same words, and the words alone when drawing fails', async () => {
  assert.deepEqual(['hangman', 'roll', '/zoom', 'fuse', 'lb', 'games', 'tools', ''].map(isGamePage), [true, true, true, true, false, false, false, false])
  const sent = [], pictures = []
  const send = async content => { sent.push(content) }
  const ask = async (prompt, rulesPicture) => {
    sent.length = 0
    await createBot({ rulesPicture, gemini: {}, state: { isOpen: () => true } })({ chatId: 'g', send, request: { prompt, command: readCommand(prompt), sender: ['a@lid'], quotedText: '', attachments: [] } })
    return sent[0]
  }
  const drawn = await ask('/help hangman', async page => { pictures.push(page); return Buffer.from('jpeg') })
  assert.deepEqual([drawn.image.toString(), drawn.caption], ['jpeg', help(false, 'hangman')])
  assert.deepEqual(pictures, [help(false, 'hangman')])
  assert.deepEqual(await ask('/help dice', async () => { throw new Error('no fonts') }), { text: help(false, 'dice') })
  assert.deepEqual(await ask('/help games', async () => { throw new Error('not asked') }), { text: help(false, 'games') })
})
