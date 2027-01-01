import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { readCommand } from '../src/commands.js'
import { createPower } from '../src/power.js'
import { createState } from '../src/state.js'
import { LINES } from '../src/voice.js'

const dir = mkdtempSync(path.join(tmpdir(), 'power-'))
after(() => rmSync(dir, { recursive: true, force: true }))

const me = { id: '910000000000@s.whatsapp.net' }, boss = '911111111111@s.whatsapp.net', other = '922222222222@s.whatsapp.net', group = '123@g.us'
const file = path.join(dir, 'state.json')

test('only the owner flips the switch, and while it is off others hear about the maintenance', () => {
  let time = 0
  const state = createState(file), check = createPower({ state, now: () => time })
  const from = (sender, text, chat = group, extra = {}) => check({
    key: { remoteJid: chat, participant: chat.endsWith('@g.us') ? sender : undefined, fromMe: false, ...extra }, message: { conversation: text }, me, owner: [boss],
    isGroupOn: chat === group, isOpen: true, isRegistered: () => false, isBotMessage: () => false
  })

  assert.equal(from(other, '/switchoff'), null)
  assert.equal(from(boss, '/switchoff', group, { fromMe: true }), null)
  assert.equal(state.isOff(), false)
  // In a group the owner never registered too.
  assert.deepEqual(from(boss, '/switchoff', '999@g.us'), { text: LINES.switchedOff })
  assert.equal(createState(file).isOff(), true)

  assert.deepEqual(from(other, '/coins'), { text: LINES.maintenance })
  assert.deepEqual(from(other, '/coins'), {})
  time = 60_000
  assert.deepEqual(from(other, '/switchon'), { text: LINES.maintenance })
  assert.equal(state.isOff(), true)
  // Talk that isn't for the bot gets nothing, and neither do chats the bot isn't in.
  time = 120_000
  assert.deepEqual(from(other, 'lol'), {})
  assert.deepEqual(from(other, '/coins', '999@g.us'), {})
  assert.equal(from(boss, '/coins'), null)

  assert.deepEqual(from(boss, '/switchon', boss), { text: LINES.switchedOn })
  assert.equal(from(other, '/coins'), null)
  assert.equal(readCommand('/switchoff').name, 'switchoff')
})
