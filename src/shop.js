import { readFileSync } from 'node:fs'
import path from 'node:path'
import { LINES } from './voice.js'

/** Letters that fit on the string. */
export const MOST_BEADS = 8
/** Everything for sale, in the order of the numbers in shop.jpg. */
export const ITEMS = [
  { id: 'lilac', name: 'lilac felt', price: 5000, look: { cloth: 'lilac' } },
  { id: 'mint', name: 'mint felt', price: 5000, look: { cloth: 'mint' } },
  { id: 'gingham', name: 'blue gingham', price: 8000, look: { cloth: 'gingham' } },
  { id: 'lemon', name: 'lemon paper', price: 8000, look: { cloth: 'lemon' } },
  { id: 'midnight', name: 'midnight felt', price: 15000, look: { cloth: 'midnight' } },
  { id: 'pink tape', name: 'pink tape', price: 1500, look: { tape: 'pink' } },
  { id: 'yellow tape', name: 'yellow tape', price: 1500, look: { tape: 'yellow' } },
  { id: 'green tape', name: 'green tape', price: 1500, look: { tape: 'green' } },
  { id: 'beads', name: 'your word in beads', price: 3000 }
]

/** /shop. Things stay theirs once bought, only the beads cost something every time. */
export function shopCommands({ request, args, chatId, send, say, coins, people, judgeQuote }) {
  const { sender, name = '' } = request
  return {
    async shop() {
      const look = people.lookOf(sender), has = coins.balance(chatId, sender), wish = args.trim()
      if (!wish) {
        const items = ITEMS.map((item, index) => ({ ...item, n: index + 1, isOwned: people.owns(sender, item.id), isOn: item.look ? Object.entries(item.look).every(([part, value]) => look[part] === value) : Boolean(look.beads) }))
        return send({ image: readFileSync(path.join(import.meta.dirname, 'shop.jpg')), caption: LINES.shop(items, has) })
      }
      if (/^reset$/i.test(wish)) { people.undress(sender); return say(LINES.shopReset) }
      const [, first, rest] = /^#?(\S+)\s*(.*)$/s.exec(wish), item = /^beads$/i.test(first) ? ITEMS.at(-1) : ITEMS[Number(first) - 1] ?? ITEMS.find(({ name: each }) => each === wish.toLowerCase())
      if (!item) return say(LINES.shopNo)
      const isOwned = people.owns(sender, item.id)
      if (isOwned) { people.wear(sender, name, item.look); return say(LINES.shopOn(item.name)) }
      const beads = item.look ? null : rest.trim().toUpperCase()
      if (beads !== null && (!/^[A-Z0-9]+$/.test(beads) || beads.length > MOST_BEADS)) return say(LINES.beadsHow(MOST_BEADS))
      if (has < item.price) return say(LINES.shopPoor(item.name, item.price, has))
      if (beads) {
        // Everyone gets to see it, in every group.
        const verdict = await judgeQuote(beads).catch(error => { console.error('Could not check the beads:', error.message); return 'unsure' })
        if (verdict !== 'ok') return say(verdict === 'unsure' ? LINES.beadsUnsure : LINES.beadsNo)
        // Checking takes a moment, in which the coins can go somewhere else.
        const left = coins.balance(chatId, sender)
        if (left < item.price) return say(LINES.shopPoor(item.name, item.price, left))
      }
      people.wear(sender, name, item.look ?? { beads }, item.look && item.id)
      await say(LINES.shopBought(item.name, item.price, coins.add(chatId, sender, -item.price, `bought ${item.name}`)))
    }
  }
}
