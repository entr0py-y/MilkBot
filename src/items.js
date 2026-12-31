import { dayOf } from './activity.js'
import { duration } from './afk.js'
import { COOLDOWN, findPower, leftOf, POWERS, SLOTS, slotsOf } from './powers.js'
import { LINES } from './voice.js'

/** /items: power-ups for coins. What they do is up to the games, this only sells them. */
export function itemCommands({ request, args, chatId, say, coins, now = Date.now }) {
  const { sender } = request
  const left = power => leftOf(coins, chatId, sender, power.id, now())
  const leftWords = (power, amount) => power.lasts ? `${duration(Math.ceil(amount / 60_000) * 60)} left` : `${amount} left`

  const inWords = time => duration(Math.ceil(time / 60_000) * 60)

  return {
    async items() {
      const has = coins.balance(chatId, sender), wish = args.trim().toLowerCase().replace(/^(?:buy\s+)?#?/, '')
      if (!wish) return say(LINES.items(POWERS.map((power, index) => ({ ...power, n: index + 1, active: left(power) ? leftWords(power, left(power)) : '' })), has, { ...slotsOf(coins, chatId, sender, now()), most: SLOTS, waits: slotsOf(coins, chatId, sender, now()).cooling.map(open => inWords(open - now())) }))
      const power = findPower(wish) ?? (/^\d+$/.test(wish) ? POWERS[Number(wish) - 1] : null)
      if (!power) return say(LINES.itemsNo)
      const still = left(power), today = dayOf(now())
      if (still) return say(LINES.powerHave(power, leftWords(power, still)))
      if (power.daily && coins.get(chatId, sender, 'powerDays')?.[power.id] === today) return say(LINES.powerToday(power.name))
      const { free, cooling } = slotsOf(coins, chatId, sender, now())
      if (!free) return say(cooling.length ? LINES.slotsCooling(inWords(cooling[0] - now())) : LINES.slotsFull(SLOTS))
      if (has < power.price) return say(LINES.shopPoor(power.name, power.price, has))
      // Buying the same one again mustn't wipe out the cooling it left behind.
      const before = power.lasts && coins.get(chatId, sender, power.id)
      if (before && before + COOLDOWN > now()) coins.set(chatId, sender, { cooling: [...coins.get(chatId, sender, 'cooling') ?? [], before + COOLDOWN] })
      coins.set(chatId, sender, { [power.id]: power.lasts ? now() + power.lasts : power.uses, powerDays: { ...coins.get(chatId, sender, 'powerDays'), [power.id]: today } })
      await say(LINES.powerBought(power, coins.add(chatId, sender, -power.price, `bought ${power.id}`)))
    }
  }
}
