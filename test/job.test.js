import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { createCoins } from '../src/coins.js'
import { readCommand, runCommand } from '../src/commands.js'
import { createJobs, JOB_EVERY, JOB_MS, JOBS_A_DAY, kinds, PAY } from '../src/job.js'
import { LINES } from '../src/voice.js'

const dir = mkdtempSync(path.join(tmpdir(), 'job-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const A = ['a@lid', '1@s.whatsapp.net'], B = ['b@lid'], file = () => path.join(dir, `${Math.random()}.json`)

function setup() {
  const world = { time: new Date(2027, 0, 2, 9).getTime() }, said = [], timers = [], coins = createCoins(file(), { now: () => world.time })
  const jobs = createJobs({ coins, now: () => world.time, announce: (chat, text) => said.push(text), later: run => { timers.push(run); return null } })
  return { world, said, timers, coins, jobs, has: ids => coins.balance('g', ids) }
}
/** Works out a job from what people see, the way they would. Returns null for the ones with words. */
function solve(kind, task) {
  const rows = task.split('\n'), numbers = (task.match(/\d+/g) ?? []).map(Number)
  if (kind === 'liar') {
    const said = rows.flatMap(row => { const [, name, says] = /^\*(\w+)\*: "(.*)"$/.exec(row) ?? []; return name ? [{ name, says }] : [] }), names = said.map(({ name }) => name)
    const truths = thief => said.filter(({ name, says }) => says === "it wasn't me" ? thief !== name : says.endsWith("didn't do it") ? thief !== says.split(' ')[0] : says.replace('it was ', '').split(' or ').includes(thief)).length
    const fits = names.filter(thief => truths(thief) === (task.includes('telling the truth') ? 1 : names.length - 1))
    assert.equal(fits.length, 1, task)
    return fits[0]
  }
  if (kind === 'witness') {
    const [, looks] = /saw (.*) shirt/.exec(task), fits = rows.filter(row => row.startsWith('*') && row.includes(`: ${looks.replace(/^a /, '').replace(' and a ', ', ')} `))
    assert.equal(fits.length, 1, task)
    return fits[0].split('*')[1]
  }
  if (kind === 'queue') {
    const more = rows.flatMap(row => { const [, a, b] = /^(\w+) is \w+ than (\w+)$/.exec(row) ?? []; return a ? [[a, b]] : [] })
    let line = [more.find(([a]) => !more.some(([, b]) => b === a))[0]]
    while (line.length < 4) line.push(more.find(([a]) => a === line.at(-1))[1])
    const [, ask] = /who's the \*(.*)\*/.exec(task)
    return ask.startsWith('second') ? line[1] : /tallest|oldest|fastest|richest/.test(ask) ? line[0] : line[3]
  }
  if (kind === 'change') return String(numbers[1] - numbers[0])
  if (kind === 'order') return String(numbers[0] * numbers[1] + numbers[2] * numbers[3] + numbers[4] * numbers[5])
  if (kind === 'bus') return String(numbers[2] * 60 + numbers[3] - numbers[0] * 60 - numbers[1])
  if (kind === 'count') return String(rows.slice(2).join('').split(/many (\S+) are/.exec(task)[1]).length - 1)
  if (kind === 'code') return rows.at(-1).replace(/[* ]/g, '').split('').map(letter => String.fromCharCode(letter.charCodeAt(0) - 1)).join('').toLowerCase()
  if (kind === 'mirror') return rows.at(-1).replace(/\*/g, '').split('').reverse().join('').toLowerCase()
  if (kind === 'calendar') { const days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']; return days[(days.findIndex(day => task.includes(day)) + numbers[0]) % 7] }
  if (kind === 'fruit') {
    const [x2, sum] = numbers, x = x2 / 2, y = sum - x, [, one] = /\n(\S+) \+ /u.exec(task), values = rows.at(-1).replace(/[*=?]/g, '').trim().split(' ')
    const value = part => part === one ? x : y
    return String(values[1] === '×' ? x * y : values[3] === '×' ? value(values[0]) + value(values[2]) * value(values[4]) : value(values[0]) + value(values[2]) + value(values[4]))
  }
  return null
}

test('every kind of job can be solved from what it says, and takes only answers', () => {
  const all = kinds()
  assert.ok(Object.keys(all).length >= 16)
  for (const [kind, make] of Object.entries(all)) for (let at = 0; at < 300; at++) {
    const job = make(), solved = solve(kind, job.task)
    if (solved !== null) assert.equal(solved, job.answer, job.task)
    assert.ok(job.isTry(job.answer) && job.isRight(job.answer) && job.isRight(` ${job.answer.toUpperCase()}! `), `${kind}: ${job.answer}`)
    assert.ok(PAY[job.level] && job.tries >= 1 && !/undefined|NaN/.test(job.task), job.task)
    assert.ok(!job.isTry('bro what are you even talking about') && !job.isRight('haha'), kind)
  }
  const { witness, order } = all, thief = witness()
  assert.ok(thief.isRight(`it was ${thief.answer}`) && thief.isRight(`its ${thief.answer}`))
  const bill = order()
  assert.ok(bill.isRight(`= ${Number(bill.answer).toLocaleString('en-US')}`))
})

test('everyone has their own job', () => {
  const { jobs, has } = setup(), task = jobs.start('g', A, 'Asha'), pay = Number(/pays \*(\d+)\*/.exec(task)[1])
  assert.ok(PAY.includes(pay))
  assert.match(jobs.start('g', A, 'Asha'), /still on this one/)
  // Only the one who has it can answer, and anyone else can take their own.
  assert.equal(jobs.isOn('g', B), false)
  assert.equal(jobs.move('g', B, '5'), null)
  assert.match(jobs.start('g', B, 'Bo'), /JOB/)
  // Taking one costs nothing and pays nothing yet.
  assert.deepEqual([has(A), has(B)], [1000, 1000])
})

/** Takes jobs until there's one that `fits`, and solves the others' time away. */
function until(fits, game) {
  for (let at = 0; at < 500; at++) {
    const text = game.jobs.start('g', A, 'Asha'), kind = fits(text)
    if (kind) return { kind, task: text.split('\n\n').slice(1, -1).join('\n\n'), pay: Number(/pays \*(\d+)\*/.exec(text)[1]) }
    game.timers.pop()()
    game.world.time += JOB_EVERY
  }
  throw new Error('That job never came.')
}

test('right pays, numbers get two tries, names one, and the time runs out', () => {
  const game = setup(), { jobs, has, said, timers, world } = game
  const isCashier = text => text.includes("you're the cashier") && 'change', isThief = text => text.includes('the camera saw') && 'witness'
  let job = until(isCashier, game), answer = solve(job.kind, job.task)
  assert.equal(jobs.isMove('g', A, 'hello'), false)
  assert.deepEqual(jobs.move('g', A, '9999'), { emoji: '❌' })
  assert.deepEqual(jobs.move('g', ['1@s.whatsapp.net'], answer), { text: LINES.jobDone(job.pay, 1000 + job.pay, JOBS_A_DAY - 1) })
  assert.equal(jobs.start('g', A, 'Asha'), LINES.jobWait('5m'))
  world.time += JOB_EVERY - 20_000
  assert.equal(jobs.start('g', A, 'Asha'), LINES.jobWait('20s'))
  world.time += 20_000
  job = until(isCashier, game), answer = solve(job.kind, job.task)
  jobs.move('g', A, '9999')
  assert.deepEqual(jobs.move('g', A, '9998'), { text: LINES.jobFired(answer) })
  world.time += JOB_EVERY
  job = until(isThief, game), answer = solve(job.kind, job.task)
  const wrong = /\*(\w+)\*: /g, names = [...job.task.matchAll(wrong)].map(([, name]) => name)
  assert.deepEqual(jobs.move('g', A, names.find(name => name !== answer)), { text: LINES.jobFired(answer) })
  world.time += JOB_EVERY
  job = until(isThief, game), answer = solve(job.kind, job.task)
  timers.at(-1)()
  assert.equal(said.at(-1), LINES.jobLate('Asha', answer))
  assert.deepEqual([jobs.isOn('g', A), has(A) > 1000, JOB_MS < JOB_EVERY], [false, true, true])
})

test('20 a day pay, and two wallets of one person count together', () => {
  const game = setup(), { jobs, coins, world } = game
  coins.set('g', A, { jobs: { day: '2027-01-02', count: JOBS_A_DAY - 1 } })
  const job = until(text => text.includes("you're the cashier") && 'change', game)
  assert.match(jobs.move('g', A, solve(job.kind, job.task)).text, /last one today/)
  world.time += JOB_EVERY
  assert.equal(jobs.start('g', A, 'Asha'), LINES.jobEnough(JOBS_A_DAY))
  world.time += 24 * 60 * 60_000
  assert.match(jobs.start('g', A, 'Asha'), /JOB/)
  const name = file()
  writeFileSync(name, JSON.stringify({ everyone: [{ ids: ['a@lid'], coins: 1000, jobAt: 5, jobs: { day: '2027-01-02', count: 12 }, robbedOn: { day: '2027-01-02', count: 1 } }, { ids: ['1@s.whatsapp.net'], coins: 1000, jobAt: 9, jobs: { day: '2027-01-02', count: 3 }, robbedOn: { day: '2027-01-01', count: 2 } }] }))
  const both = createCoins(name)
  assert.deepEqual([both.get('g', A, 'jobs').count, both.get('g', A, 'jobAt'), both.get('g', A, 'robbedOn')], [15, 9, { day: '2027-01-02', count: 1 }])
})

test('/job works as a command, and the AI does not do it for them', async () => {
  const { jobs, coins } = setup(), sent = []
  const run = (text, isGroup = true) => runCommand({
    command: readCommand(text), request: { sender: A, name: 'Asha', quotedText: '', attachments: [], targets: [], quotedAuthor: [] }, chatId: 'g', send: async content => { sent.push(content.text) },
    chat: { isGroup, group: async () => ({ people: [A, B], isAdmin: () => false }) }, mode: { language: 'english' }, activity: { nameOf: () => '' }, coins, jobs, people: { nameOf: () => '' }
  })
  assert.equal(jobs.asksForHelp('g', A, 'who is the thief'), false)
  await run('/job', false)
  await run('/job')
  await run('/work')
  assert.equal(sent[0], LINES.groupsOnly)
  assert.match(sent[1], /🧰 \*JOB\* for Asha/)
  assert.match(sent[2], /still on this one/)
  assert.equal(jobs.asksForHelp('g', A, 'who is the thief'), true)
  assert.equal(jobs.asksForHelp('g', A, 'good morning'), false)
})
