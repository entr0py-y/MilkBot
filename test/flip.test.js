import assert from 'node:assert/strict'
import test from 'node:test'
import { createBot } from '../src/bot.js'
import { readCommand } from '../src/commands.js'
import { help } from '../src/voice.js'

test('/flip lands on heads or tails, about as often', async () => {
  const landed = { heads: 0, tails: 0 }, bot = createBot({ gemini: {}, state: { isOpen: () => true } })
  for (let count = 0; count < 400; count++) {
    const prompt = count % 2 ? '/flip' : '/toss'
    await bot({ chatId: 'g', send: async ({ text }) => { landed[/^🪙 it's \*(heads|tails)\*$/.exec(text)[1]]++ }, request: { prompt, command: readCommand(prompt), sender: ['a@lid'], quotedText: '', attachments: [] } })
  }
  assert.equal(landed.heads + landed.tails, 400)
  // Six times the spread that chance gives, so this doesn't fail by itself.
  assert.ok(Math.abs(landed.heads - 200) < 60, `${landed.heads} heads`)
  assert.match(help(false, 'fun'), /\/flip/)
})
