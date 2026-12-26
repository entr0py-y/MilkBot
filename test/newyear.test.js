import assert from 'node:assert/strict'
import { test } from 'node:test'
import { awardsOf, greeting, momentAt } from '../src/newyear.js'

const at = text => momentAt(new Date(text).getTime())
test('the moments around midnight, and nothing on any other day', () => {
  assert.deepEqual(at('2026-12-31T22:59:59'), null)
  assert.deepEqual(at('2026-12-31T23:00:00'), { key: 'hour', year: 2027 })
  assert.deepEqual(at('2026-12-31T23:09:59'), { key: 'hour', year: 2027 })
  assert.deepEqual(at('2026-12-31T23:30:00'), null)
  assert.deepEqual(at('2026-12-31T23:55:00'), { key: 'five', year: 2027 })
  assert.deepEqual(at('2026-12-31T23:59:59'), null)
  assert.deepEqual(at('2027-01-01T00:00:00'), { key: 'midnight', year: 2027 })
  assert.deepEqual(at('2027-01-01T00:44:59'), { key: 'midnight', year: 2027 })
  for (const day of ['2027-01-01T00:45:00', '2027-01-02T00:00:00', '2026-12-30T23:55:00', '2027-06-15T00:00:00']) assert.equal(at(day), null, day)
})
test('awards go to people who are still here, and only for things that happened', () => {
  const people = [['a@lid', '91@s'], ['b@lid'], ['c@lid']], none = { ranking: () => [] }
  const activity = { ranking: () => [{ ids: people[0], count: 9 }, { ids: people[1], count: 4 }, { ids: people[2], count: 0 }] }
  const coins = { hasPlayed: (_, ids) => ids !== people[2], balance: (_, ids) => ids === people[1] ? 700 : 100 }
  const cards = { ranking: () => [{ ids: ['left@lid'], unique: 99 }, { ids: ['91@s'], unique: 12 }] }
  const all = { chat: 'g', people, activity, coins, cards, stones: { ranking: () => [{ ids: ['b@lid'], count: 5 }] }, poke: { ranking: () => [{ ids: ['c@lid'], badges: 1, level: 18 }] } }
  const { text, mentions } = greeting({ year: 2027, awards: awardsOf(all), hero: true })
  assert.match(text, /HAPPY NEW YEAR 2027[\s\S]*@a, 9 messages[\s\S]*collector: @a, 12 heroes[\s\S]*richest: @b, 700[\s\S]*stones: @b, 5[\s\S]*trainer: @c, 1 badge, lv 18[\s\S]*@c\n\n.*mythic/)
  assert.deepEqual(mentions, ['a@lid', 'b@lid', 'c@lid'])
  // The preview names them without tagging.
  const preview = greeting({ year: 2027, awards: awardsOf(all), nameOf: ids => ids[0] === 'a@lid' ? 'Asha' : '' })
  assert.ok(/Asha, 9/.test(preview.text) && !preview.mentions && !/mythic/.test(preview.text))
  const empty = greeting({ year: 2027, awards: awardsOf({ ...all, activity: { ranking: () => people.map(ids => ({ ids, count: 0 })) }, coins: { hasPlayed: () => false }, cards: none, stones: none, poke: none }) })
  assert.deepEqual([empty.text.split('\n').length, empty.mentions], [2, []])
})
