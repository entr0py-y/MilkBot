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
  assert.equal(await run('loan'), LINES.loanShow({ limit: 1000, min: 500, interest: 20 }))
  assert.equal(await run('loan', 'pay'), LINES.loanNone)
  assert.equal(await run('loan', 'lots'), LINES.loanHow)
  assert.equal(await run('loan', '@b 1000', { targets: B }), LINES.loanFriend)
  assert.equal(await run('loan', '200'), LINES.loanMin(500))
  assert.equal(await run('loan', '3000'), LINES.loanLimit(1000))
  const due = kickoff(world.time + LOAN_MS)
  assert.equal(await run('loan', '1000'), LINES.loanGot({ amount: 1000, owes: 1200, when: due, balance: 2000 }))
  assert.equal(await run('loan', '500'), LINES.loanOpen({ owes: 1200, when: due }))
  assert.equal(await run('coins'), `${LINES.coinsYours(2000)}\n${LINES.coinsOwed({ owes: 1200, when: due })}`)
  // A part first, then the rest. More than what's owed only takes what's owed.
  assert.match(await run('loan', 'pay 500'), /got 500 🪙\. still \*700\* to go, and you have 1500/)
  assert.match(await run('loan', 'pay 9990'), /paid off[\s\S]*\*800\* 🪙[\s\S]*up to \*2000\* now/)
  assert.equal(await run('loan', '1000'), LINES.loanToday)
  assert.equal(await run('coins'), LINES.coinsYours(800))
  for (let i = 0; i < 6; i++) {
    world.time += DAY
    await run('daily')
    await run('loan', 'max')
    await run('loan', 'pay')
  }
  assert.deepEqual([loans.of(A), loans.limitOf(A), loans.limitOf(B)], [undefined, 5000, 1000])
  assert.ok(has(A) > 0)
})

test('someone short of coins can pay a part', async () => {
  const { run, coins } = setup()
  await run('loan', '1000')
  coins.add('g', A, -1700)
  assert.equal(await run('loan', 'pay'), LINES.loanPayPoor(1200, 300))
  assert.equal(await run('loan', 'pay 0'), LINES.loanHow)
  assert.match(await run('loan', 'pay 300'), /still \*900\*/)
})

test('the bank comes when the time is up, once, and takes what is owed', async () => {
  const { run, loans, world, has } = setup()
  await run('loan', '1000')
  world.time += LOAN_MS - 1
  assert.deepEqual(loans.visit(), [])
  world.time += 1
  const [visit] = loans.visit()
  assert.deepEqual(visit, { chat: 'g', ids: A, paid: 1200, owes: 0, fee: 0 })
  assert.match(LINES.loanVisit({ who: '@a', ...visit }), /took \*1200\*[\s\S]*even/)
  assert.deepEqual([loans.visit(), has(A), loans.of(A), loans.limitOf(A)], [[], 800, undefined, 1000])
})

test('being late costs once, the bank comes back every day, and /daily goes to it first', async () => {
  const { run, loans, world, coins, has, make } = setup()
  coins.set('g', A, { trust: 3 })
  await run('loan', '4000')
  coins.add('g', A, -4200)
  world.time += LOAN_MS
  // 4800 owed, 800 found, and 20% on the 4000 that's left.
  assert.deepEqual(loans.visit(), [{ chat: 'g', ids: A, paid: 800, owes: 4800, fee: 800 }])
  assert.deepEqual([loans.visit(), has(A), loans.limitOf(A)], [[], 0, 1000])
  assert.match(await run('daily'), /\+1000 🪙\. you have \*0\*\n> 1000 🪙 of it went to the bank, 3800 to go/)
  // It's all still there after a restart.
  assert.equal(createLoans({ coins: make(), now: () => world.time }).of(A).owes, 3800)
  world.time += DAY
  assert.deepEqual(loans.visit(), [{ chat: 'g', ids: A, paid: 0, owes: 3800, fee: 0 }])
  coins.add('g', A, 5000)
  assert.doesNotMatch(await run('loan', 'pay'), /up to/)
  assert.deepEqual([has(A), loans.limitOf(A)], [1200, 1000])
  // Not late any more, so /daily is theirs again.
  world.time += DAY
  assert.doesNotMatch(await run('daily'), /bank/)
})

test("borrowed coins can't be given away, and a new wallet gets no loan", async () => {
  const { run, coins, has, world } = setup(), fresh = ['c@lid']
  await run('loan', '1000')
  coins.add('g', A, 3000)
  assert.equal(await run('give', '@b 500', { targets: B }), LINES.giveOwes(1200))
  assert.equal(await run('bounty', '@b 500', { targets: B }), LINES.giveOwes(1200))
  assert.deepEqual([has(A), has(B)], [5000, 1000])
  await run('loan', 'pay')
  assert.equal(await run('give', '@b 500', { targets: B }), LINES.gave('@b', 500))
  // Asking starts the day of a new wallet.
  assert.equal(await run('loan', '1000', { sender: fresh }), LINES.loanNew('1d 0h'))
  assert.equal(coins.balance('g', fresh), 1000)
  world.time += DAY
  assert.match(await run('loan', '1000', { sender: fresh }), /you have \*2000\*/)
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
