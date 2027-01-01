import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createCounter, createLoad } from '../src/load.js'
import { createPace } from '../src/pace.js'

/** A load with its own clock, and how busy the program is set by hand. */
function setup({ fullness } = {}) {
  const at = { time: 0, busy: 0, cpu: 0 }, jobs = createCounter(() => at.time)
  return { at, jobs, load: createLoad({ now: () => at.time, fullness, utilization: () => ({ utilization: at.busy }), cpu: () => at.cpu, converting: () => jobs.read() }) }
}

test('a quiet bot has no load, and normal answers stay far from full', () => {
  const { at, load } = setup()
  assert.deepEqual(load.now(), { level: 0, cause: 'waiting', waiting: 0, working: 0, answerMs: null, processing: 0, sending: 0 })
  for (let i = 0; i < 5; i++) { const job = load.enter(); job.begin(); at.time += 2000; job.end() }
  assert.deepEqual([load.now().level, load.now().answerMs], [0, 2000])
})

test('people waiting, slow answers, a busy phone and sending too much each fill it', () => {
  const line = setup(), jobs = Array.from({ length: 7 }, () => line.load.enter())
  jobs[0].begin()
  assert.deepEqual([line.load.now().waiting, line.load.now().working, line.load.now().level], [6, 1, 50])
  // Even one person, when they wait for long.
  line.at.time += 15_000
  assert.deepEqual([line.load.now().level, line.load.now().cause], [100, 'waiting'])
  for (const job of jobs) { job.begin(); job.end(); job.end() }
  assert.deepEqual([line.load.now().waiting, line.load.now().level, line.load.now().cause], [0, 100, 'answers'])
  // That was true two minutes ago.
  line.at.time += 120_000
  assert.equal(line.load.now().level, 0)

  const phone = setup()
  phone.at.busy = 0.9
  for (let i = 0; i < 3; i++) phone.load.look()
  assert.deepEqual([phone.load.now().level, phone.load.now().cause], [90, 'processing'])
  phone.at.busy = 0
  for (let i = 0; i < 3; i++) phone.load.look()
  assert.equal(phone.load.now().level, 0)

  assert.deepEqual([setup({ fullness: () => 0.8 }).load.now().level, setup({ fullness: () => 3 }).load.now().level], [80, 100])
})

test('a slow download is not a slow bot', () => {
  const { at, load } = setup(), job = load.enter({ isSlow: true })
  job.begin(); at.time += 60_000
  assert.equal(load.now().level, 0)
  job.end()
  assert.deepEqual([load.now().answerMs, load.now().level], [null, 0])
})

test('how close sending is to its limit', async () => {
  let time = 0
  const pace = createPace({ now: () => time })
  assert.equal(pace.fullness(), 0)
  for (let i = 0; i < 9; i++) await pace.turn(`${i}@g.us`)
  assert.ok(pace.fullness() > 0.5 && pace.fullness() < 0.7, `${pace.fullness()}`)
  time += 60_000
  assert.ok(pace.fullness() < 0.05)
  pace.pause(60_000)
  assert.equal(pace.fullness(), 1)
})

test('the converter and the other threads count as work, though the program itself is idle', async () => {
  const { at, jobs, load } = setup(), ends = [], start = () => jobs.count(new Promise((resolve, reject) => ends.push({ resolve, reject })))
  const running = [start(), start(), start()]
  assert.deepEqual([load.now().processing, load.now().level, load.now().cause], [100, 100, 'processing'])
  // A job that ran and ended between two looks still shows in the next one. One that fails ends too.
  at.time += 5000
  ends.forEach(({ resolve }, i) => i ? resolve() : ends[i].reject(new Error('no')))
  await Promise.allSettled(running)
  assert.equal(jobs.read().running, 0)
  load.look()
  assert.equal(load.now().processing, 100)
  for (let i = 0; i < 3; i++) { at.time += 5000; load.look() }
  assert.equal(load.now().processing, 0)
  // Two of three cores' worth on the threads that draw pictures.
  for (let i = 0; i < 3; i++) { at.time += 5000; at.cpu += 10_000; load.look() }
  assert.equal(load.now().processing, 67)
})
