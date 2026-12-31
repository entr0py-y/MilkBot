/**
 * Coins that people put into a game that's still going. They leave the wallet right away, so nobody can spend them twice, and the `store` knows about them
 * until the game is over: after a restart in the middle, everyone gets theirs back.
 */
/** `what` names the game in /log: "crash stake", "crash refund" and so on. */
export function createStakes({ store = { data: {}, save() {} }, coins, what = 'game' }) {
  const same = (one, other) => one.some(id => other.includes(id))
  let held = store.data.held ?? []
  const keep = list => { held = store.data.held = list; store.save() }
  /** Forgets some of them without giving anything back, and returns those. */
  function take(isGone) {
    const gone = held.filter(isGone)
    if (gone.length) keep(held.filter(each => !gone.includes(each)))
    return gone
  }
  const giveBack = isGone => { for (const { chat, ids, amount } of take(isGone)) coins.add(chat, ids, amount, `${what} refund`) }
  const of = (chat, ids) => each => each.chat === chat && (!ids || same(each.ids, ids))
  giveBack(() => true)

  return {
    put(chat, ids, amount) {
      coins.add(chat, ids, -amount, `${what} stake`)
      keep([...held, { chat, ids, amount }])
    },
    /** The game decided about someone's coins, or about everyone's in a chat. */
    settle: (chat, ids) => { take(of(chat, ids)) },
    /** Back to someone, or to everyone in a chat. */
    refund: (chat, ids) => giveBack(of(chat, ids))
  }
}
