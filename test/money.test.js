import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { createCoins } from '../src/coins.js'
import { readCommand } from '../src/commands.js'
import { playCommands } from '../src/play.js'
import { LINES } from '../src/voice.js'

const dir = mkdtempSync(path.join(tmpdir(), 'money-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const BOSS = ['1@lid'], BO = ['2@lid']

test('/money: only the owner number gives and takes, any amount', async () => {
  const coins = createCoins(path.join(dir, 'coins.json')), sent = []
  const run = async (args, { isBoss = true, targets = [], isGroup = true } = {}) => {
    await playCommands({
      request: { sender: BOSS, targets, isOwner: true }, args, chatId: 'g', say: async text => { sent.push(text) }, send: async ({ text }) => { sent.push(text) },
      chat: { isBoss, isGroup, group: async () => ({ people: [BOSS, BO] }) }, activity: {}, coins
    }).money()
    return sent.at(-1)
  }
  // Being the bot's own number or an admin isn't enough.
  assert.equal(await run('500', { isBoss: false }), LINES.ownerOnly)
  assert.equal(coins.balance('g', BOSS), 1000)
  assert.equal(await run('@2 50,00,000', { targets: BO }), LINES.moneyDone('@2', 5_000_000, 5_001_000))
  assert.equal(await run('@2 -999999999999', { targets: BO }), LINES.moneyDone('@2', -5_001_000, 0))
  assert.equal(await run('+250', { isGroup: false }), LINES.moneyDone('@1', 250, 1250))
  assert.equal(await run('@2'), LINES.moneyHow)
  assert.equal(await run('@9 5', { targets: ['9@lid'] }), LINES.coinsNobody)
  assert.equal(readCommand('/money 5').name, 'money')
})
