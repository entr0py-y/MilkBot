import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { createBounties } from '../src/bounty.js'
import { createCoins } from '../src/coins.js'
import { kickoff } from '../src/football.js'
import { createLoans, LOAN_MS } from '../src/loan.js'
import { playCommands } from '../src/play.js'
import { help, LINES } from '../src/voice.js'

const dir = mkdtempSync(path.join(tmpdir(), 'loan-test-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const A = ['a@lid', '1@s.whatsapp.net'], B = ['b@lid'], DAY = 24 * 60 * 60_000

function setup() {
  const file = path.join(dir, `${Math.random()}.json`), world = { time: new Date(2026, 11, 30, 12).getTime() }, now = () => world.time
  const make = () => createCoins(file, { now })
  const coins = make(), loans = createLoans({ coins, now })
  for (const ids of [A, B]) coins.add('g', ids, 0)
  world.time += 2 * DAY
  const run = async (command, args = '', { sender = A, targets = [] } = {}) => {
    const sent = []
    const send = async content => { sent.push(content.text) }
    await playCommands({
      request: { sender, targets, name: 'Asha' }, args, chatId: 'g', send, say: text => send({ text }), activity: { nameOf: () => 'Bo' }, coins, bounties: createBounties({ coins, now }), now: () => world.time,
      chat: { isGroup: true, group: async () => ({ people: [A, B], isAdmin: () => false }) }
    })[command]()
    return sent.join('\n')
  }
  return { coins, loans, world, run, make, has: ids => coins.balance('g', ids) }
}

test('/loan lends once, and paying in time raises the limit up to 500', async () => {
  const { run, has, world, loans } = setup()
  assert.equal(await run('loan'), LINES.loanShow({ limit: 100, min: 50, interest: 20 }))
  assert.equal(await run('loan', 'pay'), LINES.loanNone)
  assert.equal(await run('loan', 'lots'), LINES.loanHow)
  assert.equal(await run('loan', '@b 100', { targets: B }), LINES.loanFriend)
  assert.equal(await run('loan', '20'), LINES.loanMin(50))
  assert.equal(await run('loan', '300'), LINES.loanLimit(100))
  const due = kickoff(world.time + LOAN_MS)
  assert.equal(await run('loan', '100'), LINES.loanGot({ amount: 100, owes: 120, when: due, balance: 200 }))
  assert.equal(await run('loan', '50'), LINES.loanOpen({ owes: 120, when: due }))
  assert.equal(await run('coins'), `${LINES.coinsYours(200)}\n${LINES.coinsOwed({ owes: 120, when: due })}`)
  // A part first, then the rest. More than what's owed only takes what's owed.
  assert.match(await run('loan', 'pay 50'), /got 50 🪙\. still \*70\* to go, and you have 150/)
  assert.match(await run('loan', 'pay 999'), /paid off[\s\S]*\*80\* 🪙[\s\S]*up to \*200\* now/)
  assert.equal(await run('loan', '100'), LINES.loanToday)
  assert.equal(await run('coins'), LINES.coinsYours(80))
  for (let i = 0; i < 6; i++) {
    world.time += DAY
    await run('daily')
    await run('loan', 'max')
    await run('loan', 'pay')
  }
  assert.deepEqual([loans.of(A), loans.limitOf(A), loans.limitOf(B)], [undefined, 500, 100])
  assert.ok(has(A) > 0)
})

test('someone short of coins can pay a part', async () => {
  const { run, coins } = setup()
  await run('loan', '100')
  coins.add('g', A, -170)
  assert.equal(await run('loan', 'pay'), LINES.loanPayPoor(120, 30))
  assert.equal(await run('loan', 'pay 0'), LINES.loanHow)
  assert.match(await run('loan', 'pay 30'), /still \*90\*/)
})

test('the bank comes when the time is up, once, and takes what is owed', async () => {
  const { run, loans, world, has } = setup()
  await run('loan', '100')
  world.time += LOAN_MS - 1
  assert.deepEqual(loans.visit(), [])
  world.time += 1
  const [visit] = loans.visit()
  assert.deepEqual(visit, { chat: 'g', ids: A, paid: 120, owes: 0, fee: 0 })
  assert.match(LINES.loanVisit({ who: '@a', ...visit }), /took \*120\*[\s\S]*even/)
  assert.deepEqual([loans.visit(), has(A), loans.of(A), loans.limitOf(A)], [[], 80, undefined, 100])
})

test('being late costs once, the bank comes back every day, and /daily goes to it first', async () => {
  const { run, loans, world, coins, has, make } = setup()
  coins.set('g', A, { trust: 3 })
  await run('loan', '400')
  coins.add('g', A, -420)
  world.time += LOAN_MS
  // 480 owed, 80 found, and 20% on the 400 that's left.
  assert.deepEqual(loans.visit(), [{ chat: 'g', ids: A, paid: 80, owes: 480, fee: 80 }])
  assert.deepEqual([loans.visit(), has(A), loans.limitOf(A)], [[], 0, 100])
  assert.match(await run('daily'), /\+100 🪙\. you have \*0\*\n> 100 🪙 of it went to the bank, 380 to go/)
  // It's all still there after a restart.
  assert.equal(createLoans({ coins: make(), now: () => world.time }).of(A).owes, 380)
  world.time += DAY
  assert.deepEqual(loans.visit(), [{ chat: 'g', ids: A, paid: 0, owes: 380, fee: 0 }])
  coins.add('g', A, 500)
  assert.doesNotMatch(await run('loan', 'pay'), /up to/)
  assert.deepEqual([has(A), loans.limitOf(A)], [120, 100])
  // Not late any more, so /daily is theirs again.
  world.time += DAY
  assert.doesNotMatch(await run('daily'), /bank/)
})

test("borrowed coins can't be given away, and a new wallet gets no loan", async () => {
  const { run, coins, has, world } = setup(), fresh = ['c@lid']
  await run('loan', '100')
  coins.add('g', A, 300)
  assert.equal(await run('give', '@b 50', { targets: B }), LINES.giveOwes(120))
  assert.equal(await run('bounty', '@b 50', { targets: B }), LINES.giveOwes(120))
  assert.deepEqual([has(A), has(B)], [500, 100])
  await run('loan', 'pay')
  assert.equal(await run('give', '@b 50', { targets: B }), LINES.gave('@b', 50))
  // Asking starts the day of a new wallet.
  assert.equal(await run('loan', '100', { sender: fresh }), LINES.loanNew('1d 0h'))
  assert.equal(coins.balance('g', fresh), 100)
  world.time += DAY
  assert.match(await run('loan', '100', { sender: fresh }), /you have \*200\*/)
})

test('two wallets of one person become one with both loans', () => {
  const { coins, loans, world } = setup()
  loans.take('g', ['a@lid'], 100)
  loans.take('g', B, 50)
  world.time += 1000
  coins.balance('g', ['a@lid', 'b@lid'])
  assert.equal(loans.of(A).owes, 180)
  assert.equal(coins.owing().length, 1)
})

test('the loan page is in the coins menu', () => {
  assert.match(help(false, 'coins'), /\/loan 100/)
  assert.match(help(false, 'loan'), /^\*🏦 LOAN\*/)
})
