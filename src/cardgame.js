import { duration } from './afk.js'
import { collage, heroPicture } from './cardart.js'
import { DECK, findHero, heroOf, PACK, MAX_LEVEL, STATS, starsOf, statsAt, TIERS, VERSES } from './cards.js'
import { tag } from './fun.js'
import { HEROES } from './heroes.js'
import { LINES } from './voice.js'

/** Cards in one picture of a collection: five rows of five. */
const ALBUM_PAGE = 25
const clean = name => (name ?? '').replace(/[*_~`]/g, '').trim() || 'someone'
const short = (hero, level = 1) => `#${hero.n} *${hero.name}* ${starsOf(hero)}${level > 1 ? ` lv ${level}` : ''}`

/** A hero who just turned up. Their name is for the others to find, so it's neither on the card nor below it. */
export async function dealCard({ cards, portrait, chat, stars, people }) {
  let dealt = cards.spawn(chat, stars), face = await portrait(dealt.hero)
  // Without a picture nobody could say who it is, so someone else gets a turn.
  for (let tries = 0; !face && tries < 2; tries++) { dealt = cards.spawn(chat, stars); face = await portrait(dealt.hero) }
  const { hero } = dealt, wishers = dealt.wishers.filter(id => !people || people.some(ids => ids.includes(id)))
  const image = await heroPicture(hero, face, 1, { nameless: true })
  return { image, caption: LINES.cardNew(starsOf(hero), TIERS[hero.stars].name, hero.verse, wishers.map(tag)), mentions: wishers }
}

/** Answers "/claim" and a name. Returns what to say, or nothing. */
export function claimCard({ cards, chat, sender, name, guess }) {
  const got = cards.claim(chat, sender, clean(name), guess)
  if (!got) return ''
  if (got.none) return LINES.cardNothing
  if (got.ask) return LINES.cardAsk
  if (got.wrong !== undefined) return LINES.cardWrong(got.wrong)
  if (got.wait) return LINES.cardWait(got.wait)
  if (got.late !== undefined) return LINES.cardLate(got.late)
  const { hero, card, isNew } = got
  return isNew ? LINES.cardGot(clean(name), hero.name, starsOf(hero), hero.n) : LINES.cardAgain(clean(name), hero.name, card.count, hero.n)
}

function duelScreen({ players, round, picker }) {
  const [a, b] = players, mine = players[picker], { hero, level } = mine.squad[round]
  const side = player => `${player.name}'s *${player.squad[round].hero.name}* ${starsOf(player.squad[round].hero)}`
  const numbers = statsAt(hero, level).map((value, index) => `*${index + 1}* ${STATS[index]} ${value}`)
  return [`⚔️ *ROUND ${round + 1} OF 3* (${a.won}-${b.won})`, `${side(a)} vs ${side(b)}`, '', `*${mine.name}*, pick what ${hero.name} is better at:`, numbers.slice(0, 3).join('   '), numbers.slice(3).join('   ')].join('\n')
}
/** Plays a number in a fight. Returns the next screen, or nothing when it isn't their turn. */
export function pickStat({ cards, chat, sender, text }) {
  const result = cards.pick(chat, sender, text)
  if (!result) return ''
  const { stat, cards: both, values, winner, over, byStrength, byLuck, players: [a, b] } = result
  const line = `*${STATS[stat]}*: ${both[0].hero.name} ${values[0]}, ${both[1].hero.name} ${values[1]}. ${winner ? `*${winner}* takes it` : 'a tie'}`
  return over ? [line, '', ...(byLuck ? [LINES.cardByLuck] : byStrength ? [LINES.cardByStrength] : []), LINES.cardWon(over.winner, over.loser, `${Math.max(a.won, b.won)}-${Math.min(a.won, b.won)}`, over.paid)].join('\n') : `${line}\n\n${duelScreen(cards.duel(chat))}`
}
export const TOO_SLOW = { tooSlow: (loser, { winner, paid }) => `${LINES.cardAsleep(loser)}. ${LINES.cardWon(winner, loser, '', paid)}` }

/** /card and what comes after it. None of it uses the AI. */
export function cardCommands({ request, args, chatId, send, say, chat, cards, coins, portrait }) {
  const { sender, targets = [], name = '' } = request

  return {
    async cards() {
      if (!chat.isGroup) return say(LINES.groupsOnly)
      if (!cards.isOn(chatId)) return say(LINES.cardOff)
      const plain = args.replace(/@\S+/g, ' ').replace(/\s+/g, ' ').trim(), [first = '', ...rest] = plain.toLowerCase().split(' ')
      const numbers = rest.map(part => /^#?\d{1,6}$/.test(part) ? Number(part.replace('#', '')) : NaN)
      // Half a name is enough to look at someone, but not to sell them.
      const wanted = findHero(plain.split(' ').slice(1).join(' '), ['sell', 'up'].includes(first))
      const people = async () => (await chat.group()).people
      const someone = async () => targets.length ? (await people()).find(ids => ids.includes(targets[0])) : null
      const mine = n => cards.card(chatId, sender, n)

      const withFaces = list => Promise.all(list.map(async each => ({ ...each, face: await portrait(each.hero) })))
      const showAll = async (ids, title, filter, page = 1, what = '') => {
        const all = cards.collection(chatId, ids).filter(({ hero }) => !filter || hero.stars === filter || hero.verse === filter)
        if (!all.length) return say(LINES.cardNone)
        const pages = Math.ceil(all.length / ALBUM_PAGE), at = Math.min(Math.max(1, page), pages)
        const image = await collage(await withFaces(all.slice((at - 1) * ALBUM_PAGE, at * ALBUM_PAGE)), { columns: Math.min(5, Math.ceil(Math.sqrt(Math.min(all.length, ALBUM_PAGE)))), tile: 260 })
        return send({ image, caption: [`*🃏 ${title}* (${all.length} of ${HEROES.length})`, ...(pages > 1 ? [LINES.cardPage(at, pages, what, ids !== sender)] : [])].join('\n') })
      }
      /** Up to six cards someone is proud of, in one picture. */
      const showDeck = async (ids, whose, isOwn) => {
        const deck = cards.deck(chatId, ids)
        if (!deck.length) return say(LINES.cardNone)
        const image = await collage(await withFaces(deck), { columns: deck.length === 4 ? 2 : 3, tile: 360 })
        return send({ image, caption: [LINES.deckTitle(whose), deck.map(({ hero }) => hero.name).join(', '), ...(isOwn && !cards.hasDeck(chatId, ids) ? [LINES.deckHow] : [])].join('\n') })
      }

      const words = {
        help: () => say(LINES.cardHelp),
        claim: async () => { const line = claimCard({ cards, chat: chatId, sender, name, guess: rest.join(' ') }); if (line) await say(line) },
        list: async () => {
          const verse = VERSES.find(each => each.toLowerCase() === rest.filter(part => !/^\d+$/.test(part)).join(' ')), [, stars, page] = /^([1-6])\s*(?:\*|★|stars?)(?:\s+(\d+))?$/.exec(rest.join(' ')) ?? []
          const other = await someone(), theirs = other && !other.some(id => sender.includes(id))
          return showAll(theirs ? other : sender, theirs ? LINES.cardTheirs : LINES.cardYours, verse ?? (stars ? Number(stars) : null), stars ? Number(page ?? 1) : numbers.find(Boolean), verse ? verse.toLowerCase() : stars ? `${stars} stars` : '')
        },
        pack: async () => {
          const pack = cards.openPack(chatId, sender, clean(name))
          if (pack.error) return say(pack.error === 'coins' ? LINES.packPoor(PACK.price, coins.balance(chatId, sender)) : LINES.packEnough(PACK.perDay))
          const image = await collage(await withFaces(pack.cards), { columns: 3, tile: 360 })
          return send({ image, caption: [LINES.packTitle(clean(name), PACK.price), ...pack.cards.map(({ hero, count, isNew }) => `${short(hero)}${isNew ? ' new' : `, you have ${count} now`}`), LINES.packLeft(pack.left)].join('\n') })
        },
        deck: async () => {
          const other = await someone(), mineNow = cards.hasDeck(chatId, sender) ? cards.deck(chatId, sender).map(({ hero }) => hero.n) : []
          const wish = plain.split(' ').slice(1).join(' '), [, act, what] = /^(add|remove|clear|reset)\b\s*(.*)$/i.exec(wish) ?? []
          // With cards behind it, it's about their own deck, whoever's message it replies to.
          if (!wish && other && !other.some(id => sender.includes(id))) return showDeck(other, cards.nameOf(chatId, other), false)
          if (!wish) return showDeck(sender, clean(name), true)
          if (/^(?:clear|reset)$/i.test(act)) { cards.setDeck(chatId, sender, []); return say(LINES.deckCleared) }
          // Numbers can stand next to each other, names need commas because many have two words.
          const list = what ?? wish, parts = /^[#\d\s,]+$/.test(list) ? list.split(/[\s,]+/).filter(Boolean) : list.split(',').map(part => part.trim()).filter(Boolean)
          const heroes = parts.map(part => findHero(part)), unknown = parts[heroes.findIndex(hero => !hero)]
          if (!parts.length) return say(LINES.deckHow)
          if (unknown !== undefined) return say(LINES.deckWho(unknown))
          const chosen = heroes.map(({ n }) => n), lower = act?.toLowerCase()
          const next = lower === 'add' ? [...mineNow, ...chosen] : lower === 'remove' ? mineNow.filter(n => !chosen.includes(n)) : chosen
          const done = cards.setDeck(chatId, sender, next)
          if (done.missing !== undefined) return say(LINES.deckMissing(heroOf(done.missing)?.name ?? 'any cards'))
          if (done.full) return say(LINES.deckFull(DECK))
          return done.deck.length ? showDeck(sender, clean(name), true) : say(LINES.deckCleared)
        },
        album: () => {
          const all = cards.collection(chatId, sender)
          return say([LINES.cardAlbum, ...VERSES.map(verse => {
            const have = all.filter(({ hero }) => hero.verse === verse).length, most = HEROES.filter(hero => hero.verse === verse).length, full = Math.round(have / most * 8)
            return `${verse} ${'█'.repeat(full)}${'░'.repeat(8 - full)} ${have}/${most}${have === most ? ' 🏆' : ''}`
          })].join('\n'))
        },
        top: () => {
          const ranking = cards.ranking(chatId).slice(0, 5)
          return say(ranking.length ? [LINES.cardTop, ...ranking.map((player, index) => `${index + 1}. ${player.name}: *${player.score}* points, ${player.unique} ${player.unique === 1 ? 'hero' : 'heroes'}`)].join('\n') : LINES.cardNobody)
        },
        sell: () => {
          const sold = wanted && cards.sell(chatId, sender, wanted.n)
          return say(sold ? LINES.cardSold(wanted.name, sold.price, sold.balance, sold.left) : LINES.cardNotYours)
        },
        up: () => {
          if (!wanted) return say(LINES.cardUpHow)
          const done = cards.upgrade(chatId, sender, wanted.n)
          return say(done.error ? LINES.cardUpNo[done.error](wanted.name, done.cost, MAX_LEVEL) : LINES.cardUp(wanted.name, done.level, done.cost))
        },
        wish: () => {
          const list = () => cards.wishes(chatId, sender).map(n => heroOf(n).name).join(', ')
          if (!wanted) return say(rest.length ? LINES.cardWho : LINES.cardWishes(list()))
          const done = cards.wish(chatId, sender, clean(name), wanted.n)
          return say(done.error ? LINES.cardWishFull(list()) : done.on ? LINES.cardWish(wanted.name) : LINES.cardUnwish(wanted.name))
        },
        trade: async () => {
          const other = await someone(), [give, want] = numbers
          if (!other || !give || !want || give === want) return say(LINES.cardTradeHow)
          if (other.some(id => sender.includes(id))) return say(LINES.cardSelf)
          if (!mine(give)) return say(LINES.cardNotYours)
          if (!cards.card(chatId, other, want)) return say(LINES.cardNotTheirs(want))
          if (cards.hasOffer(chatId, other, sender)) return say(LINES.cardOfferWaits)
          cards.offer(chatId, sender, other, give, want)
          return send({ text: LINES.cardOffer(tag(other[0]), clean(name), short(heroOf(give), 1), short(heroOf(want), 1)), mentions: [other[0]] })
        },
        accept: async () => {
          // Whatever they were asked last is what their yes is about.
          const deal = cards.askedToFight(chatId, sender) ? null : cards.settle(chatId, sender, true)
          if (deal) return say(deal.done ? LINES.cardTraded(deal.names[0], heroOf(deal.want).name, deal.names[1], heroOf(deal.give).name) : LINES.cardGone)
          if (cards.isBusy(chatId)) return say(LINES.cardBusy)
          const duel = cards.accept(chatId, sender, TOO_SLOW)
          return say(duel ? duelScreen(duel) : LINES.cardNoOffer)
        },
        decline: () => say((!cards.askedToFight(chatId, sender) && cards.settle(chatId, sender, false)) || cards.refuse(chatId, sender) ? LINES.cardNo : LINES.cardNoOffer),
        market: () => {
          if (rest.length) {
            const price = numbers.at(-1), hero = findHero(plain.split(' ').slice(1, -1).join(' '), true)
            if (!hero || !price) return say(LINES.cardMarketHow)
            const listing = cards.list(chatId, sender, hero.n, price)
            return say(listing.error ? { missing: LINES.cardNotYours, price: LINES.cardMarketHow, full: LINES.cardMarketFull }[listing.error] : LINES.cardListed(hero.name, listing.price, listing.id))
          }
          const all = cards.market(chatId)
          return say(all.length ? [LINES.cardMarket, ...all.map(({ id, n, price, name: seller }) => `*${id}.* ${heroOf(n).name} ${starsOf(heroOf(n))} *${price}* 🪙 from ${seller}`), LINES.cardBuyHow].join('\n') : LINES.cardMarketEmpty)
        },
        buy: () => {
          const bought = cards.buy(chatId, sender, clean(name), numbers[0])
          return say(bought.error ? bought.error === 'coins' ? LINES.cardBuyPoor(bought.price, coins.balance(chatId, sender)) : bought.error === 'owes' ? LINES.giveOwes(bought.owes) : bought.error === 'new' ? LINES.cardBuyNew(duration(Math.ceil(bought.wait / 60_000) * 60)) : bought.error === 'limit' ? LINES.cardBuyLimit(bought.price, bought.left) : LINES.cardBuyGone : bought.own ? LINES.cardTookBack(heroOf(bought.n).name) : LINES.cardBought(heroOf(bought.n).name, bought.price, bought.name))
        },
        squad: () => {
          if (rest.length && !cards.setSquad(chatId, sender, numbers)) return say(LINES.cardSquadHow)
          const squad = cards.squad(chatId, sender)
          return say(squad.length ? [LINES.cardSquad, ...squad.map(({ hero, level }, index) => `${index + 1}. ${short(hero, level)}`)].join('\n') : LINES.cardNone)
        },
        battle: async () => {
          const other = await someone()
          if (!other) return say(LINES.cardBattleHow)
          if (other.some(id => sender.includes(id))) return say(LINES.cardSelf)
          if (cards.isBusy(chatId)) return say(LINES.cardBusy)
          if (cards.squad(chatId, sender).length < 3) return say(LINES.cardFew)
          if (cards.squad(chatId, other).length < 3) return say(LINES.cardTheyFew)
          cards.invite(chatId, sender, other)
          return send({ text: LINES.cardInvite(tag(other[0]), clean(name)), mentions: [other[0]] })
        },
        quit: () => { const over = cards.giveUp(chatId, sender); return say(over ? LINES.cardWon(over.winner, over.loser, '', over.paid) : LINES.cardNoFight) }
      }
      if (Object.hasOwn(words, first)) return words[first]()
      if (!plain) {
        const other = await someone()
        return other && !other.some(id => sender.includes(id)) ? showAll(other, LINES.cardTheirs) : showAll(sender, LINES.cardYours)
      }

      const hero = findHero(plain)
      if (!hero) return say(LINES.cardWho)
      const own = mine(hero.n), owners = cards.owners(chatId, hero.n)
      await send({ image: await heroPicture(hero, await portrait(hero), own?.level ?? 1), caption: [short(hero, own?.level ?? 1), own ? LINES.cardHave(own.count) : LINES.cardHaveNot, owners.length ? LINES.cardOwners(owners.slice(0, 5).join(', '), Math.max(0, owners.length - 5)) : LINES.cardUnowned].join('\n') })
    }
  }
}
/** What someone says after "/claim", or null when it's something else. The bare word counts too, to tell them how it's done. */
export const claimOf = text => /^\s*(?:\/claim\b\s*(.*)|claim[!.\s]*)$/is.exec(text)?.slice(1).map(guess => (guess ?? '').trim())[0] ?? null
