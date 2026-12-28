import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { cleanUp, isCleaningTime } from '../src/cleanup.js'

test('the nightly clean runs once, in the hour after midnight', () => {
  const at = (hour, minute = 0) => new Date(2026, 11, 28, hour, minute).getTime()
  assert.equal(isCleaningTime(at(0, 1), ''), true)
  assert.equal(isCleaningTime(at(0, 30), new Date(at(0, 1)).toDateString()), false)
  assert.equal(isCleaningTime(at(23, 59), ''), false)
  assert.equal(isCleaningTime(at(12), ''), false)
})

test('the nightly clean removes old leftovers, keeps fresh ones and other files, and cuts big logs', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'clean-test-')), temp = path.join(root, 'tmp'), data = path.join(root, 'data')
  mkdirSync(temp), mkdirSync(data)
  const old = (Date.now() - 2 * 60 * 60_000) / 1000
  for (const name of ['wa-bot-abc', 'wa-song-xyz', 'wa-song-cache', 'wa-post-1', 'wa-effect-2']) {
    mkdirSync(path.join(temp, name)), writeFileSync(path.join(temp, name, 'file'), 'x'.repeat(1000)), utimesSync(path.join(temp, name), old, old)
  }
  mkdirSync(path.join(temp, 'wa-bot-busy')), writeFileSync(path.join(temp, 'wa-bot-busy', 'file'), 'x')
  mkdirSync(path.join(temp, 'someone-else')), utimesSync(path.join(temp, 'someone-else'), old, old)
  const lines = Array.from({ length: 70_000 }, (_, at) => `line ${at} ${'.'.repeat(80)}`).join('\n') + '\n'
  writeFileSync(path.join(data, 'bot.log.old'), lines)
  writeFileSync(path.join(data, 'bot.log'), 'small\n')

  const { removed, freed } = await cleanUp({ temp, data })
  assert.equal(removed, 6)
  assert.ok(freed > 5000)
  for (const name of ['wa-bot-abc', 'wa-song-xyz', 'wa-song-cache', 'wa-post-1', 'wa-effect-2']) assert.equal(existsSync(path.join(temp, name)), false, name)
  assert.ok(existsSync(path.join(temp, 'wa-bot-busy')))
  assert.ok(existsSync(path.join(temp, 'someone-else')))
  const kept = readFileSync(path.join(data, 'bot.log.old'), 'utf8')
  assert.ok(statSync(path.join(data, 'bot.log.old')).size <= 1_000_000)
  assert.match(kept, /^line \d+ /)
  assert.ok(kept.endsWith('line 69999 ' + '.'.repeat(80) + '\n'))
  assert.equal(readFileSync(path.join(data, 'bot.log'), 'utf8'), 'small\n')
})
