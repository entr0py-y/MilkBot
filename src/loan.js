import { dayOf } from './activity.js'

export const LOAN_MIN = 500
/** The first loan. Every one that's paid back in time allows this much more, up to the most. */
export const LOAN_STEP = 1000, LOAN_MAX = 5000
/** What the bank wants on top, in percent. Being late costs the same again on what's still open, once. */
export const INTEREST = 20
export const LOAN_MS = 3 * 24 * 60 * 60_000
/** How often the bank comes back for someone who's late. */
const AGAIN_MS = 24 * 60 * 60_000

const withInterest = amount => Math.ceil(amount * (100 + INTEREST) / 100)

/**
 * Coins from the bank, one loan at a time. What someone owes is kept in their wallet as { owes, due, chat, late }, so it's the same in every group.
 * `trust` next to it counts the loans they paid back in time.
 */
export function createLoans({ coins, now = Date.now }) {
  const of = ids => coins.get(null, ids, 'loan')
  const limitOf = ids => Math.min(LOAN_MAX, LOAN_STEP * (1 + (coins.get(null, ids, 'trust') ?? 0)))
  /** Moves coins from a wallet to the bank, never more than there is on either side. Returns { paid, owes, balance }. */
  function collect(ids, amount, why = 'loan repaid') {
    const loan = of(ids), paid = Math.min(amount, loan.owes, coins.balance(null, ids)), owes = loan.owes - paid
    const balance = coins.add(null, ids, -paid, why)
    coins.set(null, ids, { loan: owes ? { ...loan, owes } : undefined })
    return { paid, owes, balance }
  }

  return {
    of, limitOf,
    /** Lends someone coins, or says why not: { error: 'open' | 'today' | 'new' | 'limit' }. */
    take(chat, ids, amount) {
      const today = dayOf(now()), { wait } = coins.handing(chat, ids), limit = limitOf(ids)
      if (of(ids)) return { error: 'open' }
      // Extra numbers would be free money. Their day starts now, also when they never used a coin before.
      if (wait) { coins.set(chat, ids, {}); return { error: 'new', wait } }
      if (amount > limit) return { error: 'limit', limit }
      // Or someone would borrow and pay back five times in a row to get the biggest one.
      if (coins.get(chat, ids, 'loanDay') === today) return { error: 'today' }
      const loan = { owes: withInterest(amount), due: now() + LOAN_MS, chat }
      coins.set(chat, ids, { loan, loanDay: today })
      return { ...loan, balance: coins.add(chat, ids, amount, 'loan received') }
    },
    /** Someone pays by themselves. In time, and the next loan can be bigger. */
    pay(ids, amount) {
      const { late } = of(ids), before = limitOf(ids), result = collect(ids, amount)
      if (!result.owes && !late && before < LOAN_MAX) coins.set(null, ids, { trust: (coins.get(null, ids, 'trust') ?? 0) + 1 })
      return { ...result, limit: limitOf(ids), isMore: limitOf(ids) > before }
    },
    /** What someone who's late just got goes to the bank first. Null for everyone else. */
    garnish: (ids, amount) => of(ids)?.late ? collect(ids, amount, 'bank took it from daily') : null,
    /** The bank comes for every loan whose time is up, and takes what it finds, as [{ chat, ids, paid, owes, fee }]. Whoever is still short is late, and it comes back every day. */
    visit() {
      return coins.owing().filter(({ loan }) => loan.due <= now()).map(({ ids, loan }) => {
        const { paid, owes } = collect(ids, loan.owes, 'bank took it for loan')
        if (!owes) return { chat: loan.chat, ids, paid, owes, fee: 0 }
        const fee = loan.late ? 0 : withInterest(owes) - owes
        coins.set(null, ids, { loan: { ...loan, owes: owes + fee, late: true, due: now() + AGAIN_MS }, trust: 0 })
        return { chat: loan.chat, ids, paid, owes: owes + fee, fee }
      })
    }
  }
}
