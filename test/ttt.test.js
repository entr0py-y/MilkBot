import assert from 'node:assert/strict'
import test from 'node:test'
import sharp from 'sharp'
import { playCommands } from '../src/play.js'
import { createTtt, lineOf, renderTtt } from '../src/ttt.js'
import { LINES } from '../src/voice.js'

const A = ['a@lid', '1@s.whatsapp.net'], B = ['b@lid'], C = ['c@lid']
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }

function setup({ coins = 450, draw = async () => Buffer.from('board') } = {}) {
  const sent = [], edits = [], paid = [], marks = [], timers = [], drawn = []
  const ttt = createTtt({
    say: async (_, content) => { (content.edit ? edits : sent).push(content); return { key: { id: `m${sent.length}` } } },
    draw: async data => { drawn.push(data); return draw(data) }, random: () => 1,
    pay: (_, ids, amount) => { paid.push([ids[0], amount]); return coins }, mark: (_, ids, name, what) => marks.push(`${name} ${what}`),
    later: (act, ms) => { timers.push({ act, ms }); return {} }
  })
  const start = async () => { ttt.challenge('g', A, 'Asha', B); await settle(); assert.equal(ttt.reacted('g', B, 'Bo', 'm1', '👍'), true); await settle() }
  const play = async moves => { for (const [at, move] of [...moves].entries()) { ttt.move('g', at % 2 ? B : A, move); await settle() } }
  return { ttt, sent, edits, paid, marks, drawn, start, play, late: async () => { timers.at(-1).act(); await settle() }, last: () => sent.at(-1), says: () => sent.at(-1).caption ?? sent.at(-1).text }
}

test('ttt: only the one who was asked can take it, and every move comes as one sticker', async () => {
  const { ttt, sent, edits, paid, marks, drawn, play, last, says } = setup()
  ttt.challenge('g', A, 'Asha', B)
  await settle()
  assert.match(says(), /@b, Asha wants to play you[\s\S]*\*in:\* Asha$/)
  assert.deepEqual([ttt.reacted('g', C, 'Cy', 'm1', '👍'), ttt.reacted('g', A, 'Asha', 'm1', '👍'), ttt.reacted('g', B, 'Bo', 'mx', '👍'), ttt.reacted('g', B, 'Bo', 'm1', '')], [false, false, false, false])
  assert.equal(edits.length, 0)
  assert.equal(ttt.reacted('g', B, '*Bo*', 'm1', '👍'), true)
  await settle()
  // The message they reacted to now has both names.
  assert.deepEqual(edits, [{ text: LINES.tttIn(['Asha', 'Bo']), edit: { id: 'm1' } }])
  assert.deepEqual([last().sticker.toString(), last().mentions, drawn[0].turn, drawn[0].names], ['board', ['a@lid'], 0, ['Asha', 'Bo']])
  assert.deepEqual([ttt.isMove('g', A, '5'), ttt.isMove('g', B, '5'), ttt.isMove('g', A, '10'), ttt.isMove('g', A, '0'), ttt.isMove('g', A, '5 bro'), ttt.isMove('g', C, '5')], [true, false, false, false, false, false])
  await play('1')
  assert.equal(ttt.move('g', B, '1'), '❌')
  ttt.move('g', B, '4')
  await settle()
  await play('253')
  assert.deepEqual([ttt.isOn('g'), says(), drawn.at(-1).line, drawn.at(-1).turn], [false, LINES.tttWon('@a', 450), [0, 1, 2], null])
  assert.deepEqual([paid, marks.sort()], [[['a@lid', 450]], ['Asha played:ttt', 'Asha tttWins', 'Asha won:ttt', 'Bo played:ttt']])
  // The empty board and one for each of the five moves. In words there's only the question, how it works and who won.
  assert.deepEqual([sent.filter(({ sticker }) => sticker).length, sent.length], [6, 9])
  assert.match(sent[1].text, /@a starts\. text a number/)
})

test('ttt: a draw pays nothing, and a win without paid games left does not count', async () => {
  const draw = setup()
  await draw.start()
  await draw.play('123547698')
  assert.deepEqual([draw.says(), draw.paid.length, draw.marks.length, draw.ttt.isOn('g')], [LINES.tttDraw, 0, 0, false])
  const fun = setup({ coins: 0 })
  await fun.start()
  await fun.play('14253')
  assert.match(fun.says(), /just for fun/)
  assert.equal(fun.marks.length, 0)
})

test('ttt: being too slow loses a game that had really begun, and nothing before that', async () => {
  const early = setup()
  await early.start()
  await early.play('1')
  await early.late()
  assert.deepEqual([early.says(), early.paid.length], [LINES.tttLeft('@b', '@a', null), 0])
  const real = setup()
  await real.start()
  await real.play('14250')
  await real.late()
  assert.deepEqual([real.says(), real.paid], [LINES.tttLeft('@a', '@b', 450), [['b@lid', 450]]])
  const nobody = setup()
  nobody.ttt.challenge('g', A, 'Asha')
  await settle()
  await nobody.late()
  assert.deepEqual([nobody.says(), nobody.ttt.isOn('g')], [LINES.tttNobody('Asha'), false])
})

test('ttt: without a sticker the board comes in letters', async () => {
  const { start, play, last } = setup({ draw: async () => { throw new Error('no fonts') } })
  await start()
  await play('5')
  assert.match(last().text, /^1️⃣2️⃣3️⃣\n4️⃣❌6️⃣\n7️⃣8️⃣9️⃣\n\n⭕ @b/)
})

test('ttt: every line wins, and the sticker is one', async () => {
  assert.equal(lineOf([0, 1, 0, 1, 0, 1, 1, 0, 1]), null)
  assert.deepEqual(lineOf([1, 0, 0, 0, 1, 0, null, null, 1]), [0, 4, 8])
  assert.equal(lineOf(Array(9).fill(null)), null)
  for (const data of [{ cells: Array(9).fill(null), names: ['Asha', 'Bo'], turn: 0 }, { cells: [0, 0, 0, 1, 1, null, null, null, null], names: ['', '😀'], line: [0, 1, 2] }, { cells: [0, 1, 0, 0, 1, 1, 1, 0, 0], names: ['a', 'b'] }]) {
    const { format, width, height } = await sharp(await renderTtt(data)).metadata()
    assert.deepEqual([format, width, height], ['webp', 512, 512])
  }
})

test('/ttt and /imposter: who can play, one game at a time, and stopping', async () => {
  const said = [], { ttt } = setup(), opened = []
  const imposter = { isOn: () => opened.length > 0, isLobby: () => true, isStarter: () => true, open: (...about) => opened.push(about), go: () => false, stop: () => { opened.length = 0 } }
  const people = [A, B, C], run = async (name, args = '', { sender = A, targets = [], tagsMe = false, isGroup = true } = {}) => {
    said.length = 0
    await playCommands({ request: { sender, targets, tagsMe, name: sender[0][0] }, args, chatId: 'g', say: text => said.push(text), send: () => {}, chat: { isGroup, group: async () => ({ people, isAdmin: () => false }) }, activity: {}, coins: {}, ttt, imposter })[name]()
    return said[0]
  }
  assert.equal(await run('ttt', '', { isGroup: false }), LINES.groupsOnly)
  assert.equal(await run('ttt', '@a', { targets: ['a@lid'] }), LINES.tttSelf)
  assert.equal(await run('ttt', '', { tagsMe: true }), LINES.tttMe)
  assert.equal(await run('ttt', '@z', { targets: ['z@lid'] }), LINES.coinsNobody)
  assert.equal(await run('ttt', 'yes', { sender: B }), LINES.tttNotAsked)
  assert.equal(await run('ttt', '@b', { targets: ['b@lid'] }), undefined)
  assert.equal(await run('ttt', '@b', { sender: C, targets: ['b@lid'] }), LINES.tttOn)
  assert.equal(await run('imposter'), LINES.finishFirst('ttt'))
  assert.equal(await run('ttt', 'yes', { sender: C }), LINES.tttNotAsked)
  assert.equal(await run('ttt', 'yes', { sender: B }), undefined)
  assert.equal(await run('ttt', 'stop', { sender: C }), LINES.hangNotYours)
  assert.equal(await run('ttt', 'stop', { sender: B }), LINES.tttStopped)
  await run('ttt', '@b', { targets: ['b@lid'] })
  assert.equal(await run('ttt', 'no', { sender: C }), LINES.tttNotAsked)
  assert.equal(await run('ttt', 'no', { sender: B }), LINES.tttRefused)
  assert.equal(await run('imposter'), undefined)
  assert.equal(await run('ttt', '@b', { targets: ['b@lid'] }), LINES.finishFirst('imposter'))
  assert.equal(await run('imposter'), LINES.imposterJoin)
  assert.equal(await run('imposter', 'go'), LINES.imposterFew(3))
  assert.equal(await run('cancel'), LINES.cancelled('imposter'))
})
