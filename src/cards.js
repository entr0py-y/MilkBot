import { randomInt } from 'node:crypto'
import { GIVE_A_DAY } from './coins.js'
import { HEROES } from './heroes.js'
import { personOf } from './play.js'

/** The next hero comes this long after the last one, different every time so nobody can wait for it. */
const SOONEST_MS = 10 * 60_000, LATEST_MS = 15 * 60_000
const SILENT_MS = 45 * 60_000
const HEAD_START_MS = 20_000
const QUICK_MS = 10_000
const OFFER_MS = 10 * 60_000
const TURN_MS = 60_000
const NOT_AGAIN = 40
const LEVEL_BONUS = 4
export const MAX_LEVEL = 5
export const DUEL_PRIZE = 30
const MAX_WRONG = 5
export const DECK = 6
/** A pack costs more than its cards bring, so nobody gets rich by opening them. */
export const PACK = { cards: 3, price: 200, perDay: 3, sure: 3 }
const SQUAD = 3, MAX_WISHES = 3, MAX_LISTINGS = 5
/** Nobody could pay more in a day. */
const MAX_PRICE = GIVE_A_DAY

/** What the stars mean. `chance` is out of 1000 per card, `price` what the bot pays for a copy. The more famous, the rarer. */
export const TIERS = {
  1: { name: 'common', chance: 300, price: 5 },
  2: { name: 'uncommon', chance: 280, price: 10 },
  3: { name: 'rare', chance: 220, price: 20 },
  4: { name: 'epic', chance: 130, price: 50 },
  5: { name: 'legendary', chance: 55, price: 120 },
  6: { name: 'mythic', chance: 15, price: 300 }
}
export const STATS = ['brains', 'strength', 'speed', 'toughness', 'power', 'fighting']
export const VERSES = [...new Set(HEROES.map(({ verse }) => verse))]

const byNumber = new Map(HEROES.map(hero => [hero.n, hero]))
export const heroOf = number => byNumber.get(number)
export const starsOf = hero => '★'.repeat(hero.stars)
export const statsAt = (hero, level = 1) => hero.stats.map(value => value + (level - 1) * LEVEL_BONUS)
const total = (hero, level) => statsAt(hero, level).reduce((sum, value) => sum + value, 0)
const simple = text => text.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '')

/** A name without what people leave out or write differently: "Dr. Strange" and "doctor strange" are the same. */
const spoken = text => simple(text.toLowerCase().replace(/\bdr\b\.?/g, 'doctor').replace(/\bmr\b\.?/g, 'mister').replace(/^\s*the\s+/, ''))
/** How many letters have to be typed, removed or changed to turn one word into the other. */
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}
const SHORT = ['doom', 'lex', 'drax', 'zod', 'ivy', 'fury', 'croc', 'gwen', 'jean', 'ghul']
const wordsOf = name => name.toLowerCase().split(/[^a-z0-9]+/).filter(word => word.length >= 5 || SHORT.includes(word))
/**
 * Whether a guess means this hero. Hyphens, spaces and about one wrong letter in four are fine, and so is a word only they have,
 * like "widow". Another hero's exact name is always wrong, however close it is.
 */
export function isRight(hero, guess) {
  const said = spoken(guess), name = spoken(hero.name)
  if (!said) return false
  if (said === name) return true
  if (HEROES.some(other => other !== hero && spoken(other.name) === said)) return false
  const off = distance(said, name)
  if (off <= Math.max(1, Math.floor(name.length / 4))) return !HEROES.some(other => other !== hero && distance(said, spoken(other.name)) < off)
  return wordsOf(hero.name).some(word => word === said && !HEROES.some(other => other !== hero && wordsOf(other.name).includes(word)))
}

/** Finds a hero by number or name. The exact name wins over one that only starts with it. */
export function findHero(text, exact = false) {
  const number = /^#?(\d{1,4})$/.exec(text.trim())?.[1]
  if (number) return heroOf(Number(number)) ?? null
  const wanted = spoken(text)
  if (wanted.length < 2) return null
  const same = HEROES.find(({ name }) => spoken(name) === wanted)
  return same || exact ? same ?? null : HEROES.find(({ name }) => spoken(name).startsWith(wanted)) ?? HEROES.find(({ name }) => spoken(name).includes(wanted)) ?? null
}
export const upgradeCost = (hero, level) => 25 * hero.stars * level

/**
 * Heroes that show up in a group, and who owns them. Every group is its own world.
 * `later(act, ms)` runs a timer, and `announce(chat, text)` says something nobody asked for right now.
 */
export function createCards({ store, coins, random = randomInt, now = Date.now, today = () => '', later = setTimeout, announce = () => {}, mark = () => {}, beat = () => {} }) {
  const { data } = store
  /** When someone last wrote in each group. Not saved: after a restart, cards wait for the first message. */
  const talkedAt = new Map()
  const offers = new Map(), invites = new Map(), duels = new Map()

  const world = chat => data[chat] ??= { on: false, last: null, shown: [], players: [], market: [], listing: 1 }
  const playerOf = (chat, ids) => {
    const [player, ...others] = data[chat]?.players.filter(each => each.ids.some(id => ids.includes(id))) ?? []
    // When WhatsApp first showed only one of someone's ids and later the other, they have two records, which become one here.
    for (const other of others) {
      player.ids = [...new Set([...player.ids, ...other.ids])]
      for (const [n, { count, level }] of Object.entries(other.cards)) {
        const card = player.cards[n] ??= { count: 0, level: 1 }
        card.count += count
        card.level = Math.max(card.level, level)
      }
      player.wishes = [...new Set([...player.wishes, ...other.wishes])].slice(0, MAX_WISHES)
      data[chat].players = data[chat].players.filter(each => each !== other)
    }
    return player
  }
  /** Every id the bot knows of someone, because a message may only have one of them. */
  const allOf = (chat, ids) => [...new Set([...ids, ...playerOf(chat, ids)?.ids ?? []])]
  function open(chat, ids, name) {
    let player = playerOf(chat, ids)
    if (!player) world(chat).players.push(player = { ids: [], name: '', cards: {}, squad: [], wishes: [] })
    player.ids = [...new Set([...player.ids, ...ids])]
    if (name) player.name = name
    return player
  }
  const has = (player, n) => player?.cards[n]
  const give = (player, n) => {
    if (!has(player, n)) player.wishes = player.wishes.filter(other => other !== n)
    const card = player.cards[n] ??= { count: 0, level: 1 }
    card.count++
    return card
  }
  /** Takes one copy away. The last one takes its level with it. */
  const take = (player, n) => {
    if (--player.cards[n].count > 0) return
    delete player.cards[n]
    player.squad = player.squad.filter(other => other !== n)
    if (player.deck) player.deck = player.deck.filter(other => other !== n)
  }
  const owned = player => Object.entries(player?.cards ?? {}).map(([n, { count, level }]) => ({ hero: heroOf(Number(n)), count, level })).filter(({ hero }) => hero)
  /** The three they chose, filled up with their strongest. */
  const squadOf = player => {
    const strongest = owned(player).sort((a, b) => total(b.hero, b.level) - total(a.hero, a.level)).map(({ hero }) => hero.n)
    return [...new Set([...player.squad.filter(n => has(player, n)), ...strongest])].slice(0, SQUAD)
  }
  /** When the next one is due. Cards from before the times were random have none written down. */
  const nextAt = last => last ? last.next ?? last.at + SOONEST_MS : -Infinity
  /** How many stars the next card has, by the chances of the tiers. `least` leaves out the ones below. */
  function rollStars(least = 1) {
    const tiers = Object.keys(TIERS).map(Number).filter(tier => tier >= least)
    let roll = random(tiers.reduce((sum, tier) => sum + TIERS[tier].chance, 0))
    return tiers.find(tier => (roll -= TIERS[tier].chance) < 0)
  }
  /** A card can be claimed until the next one could come. */
  const isCurrent = last => Boolean(last) && now() < nextAt(last)

  function endDuel(chat, winner, loser) {
    duels.delete(chat)
    mark(chat, winner.ids, winner.name, 'cardWins')
    beat(chat, 'a card fight', [winner], [loser])
    return { winner: winner.name, loser: loser.name, paid: coins.earn(chat, winner.ids, DUEL_PRIZE, today()).paid }
  }
  function watch(chat, duel, say) {
    const count = ++duel.count
    later(() => {
      if (duels.get(chat) !== duel || duel.count !== count) return
      const loser = duel.players[duel.picker], winner = duel.players[1 - duel.picker]
      announce(chat, say.tooSlow(loser.name, endDuel(chat, winner, loser)))
    }, TURN_MS)?.unref?.()
  }

  return {
    isOn: chat => Boolean(data[chat]?.on),
    turnOn(chat) { world(chat).on = true; talkedAt.set(chat, now()); store.save() },
    /** Everyone keeps their cards for when it's turned on again. */
    turnOff(chat) { duels.delete(chat); if (data[chat]) { data[chat].on = false; store.save() } },
    talked(chat) { if (data[chat]?.on) talkedAt.set(chat, now()) },
    /** Groups that should get a card now: the time for the next one has come, and someone wrote in the last 45 minutes. */
    due: () => Object.keys(data).filter(chat => data[chat].on && now() >= nextAt(data[chat].last) && now() - (talkedAt.get(chat) ?? -Infinity) < SILENT_MS),

    /** A new hero turns up. Whoever wished for them is returned too. `wanted` is for special days: how many stars it has to have. */
    spawn(chat, wanted) {
      const here = world(chat), stars = wanted ?? rollStars()
      const tier = HEROES.filter(hero => hero.stars === stars), fresh = tier.filter(({ n }) => !here.shown.includes(n))
      const pool = fresh.length ? fresh : tier, hero = pool[random(pool.length)]
      here.shown = [...here.shown, hero.n].slice(-NOT_AGAIN)
      here.last = { n: hero.n, at: now(), next: now() + SOONEST_MS + random(LATEST_MS - SOONEST_MS + 1), before: here.last?.by ?? here.last?.before ?? null, by: null }
      store.save()
      return { hero, wishers: here.players.filter(({ wishes }) => wishes.includes(hero.n)).map(({ ids }) => ids[0]) }
    },
    /**
     * Someone names the hero. Returns null when there is nothing to say, { none } without a card, { wait } for whoever got the last one,
     * who starts a bit later, { late } with the name of who was faster, { ask } without a guess, { wrong } with the tries they have left,
     * or the { hero, card, isNew } they now own.
     */
    claim(chat, sender, name, guess = '') {
      const last = data[chat]?.last, ids = allOf(chat, sender)
      if (!data[chat]?.on) return null
      if (!isCurrent(last)) return { none: true }
      if (last.by) {
        // Said once per card. Five people being told they were slow is just noise.
        if (last.told || ids.includes(last.by)) return null
        last.told = true
        return { late: playerOf(chat, [last.by])?.name ?? '' }
      }
      const early = last.at + HEAD_START_MS - now()
      if (early > 0 && ids.includes(last.before)) return { wait: Math.ceil(early / 1000) }
      if (!simple(guess)) return { ask: true }
      const hero = heroOf(last.n), tries = Math.max(0, ...ids.map(id => (last.tries ??= {})[id] ?? 0))
      // Reading out the whole list isn't knowing it.
      if (tries >= MAX_WRONG) return null
      if (!isRight(hero, guess)) {
        for (const id of ids) last.tries[id] = tries + 1
        store.save()
        return { wrong: MAX_WRONG - tries - 1 }
      }
      const player = open(chat, ids, name), isNew = !has(player, last.n)
      last.by = personOf(ids)
      const card = give(player, last.n)
      store.save()
      mark(chat, ids, name, 'claims')
      if (now() - last.at < QUICK_MS) mark(chat, ids, name, 'quick')
      if (!tries) mark(chat, ids, name, 'clean')
      return { hero, card, isNew }
    },
    /** The card is out now, so being quick and the head start count from here. When it couldn't be sent, there is none. */
    posted(chat, worked = true) { if (data[chat]?.last) { if (worked) data[chat].last.at = now(); else data[chat].last.next = now() + 60_000; store.save() } },
    /** Whether a text gives away who is showing. */
    isSpoiled: (chat, text) => {
      const last = data[chat]?.on && isCurrent(data[chat].last) && !data[chat].last.by ? data[chat].last : null
      if (!last) return false
      const plain = words => words.toLowerCase().replace(/\bdr\b\.?/g, 'doctor').replace(/\bmr\b\.?/g, 'mister')
      // Whole words only: "nothing" doesn't give away the Thing.
      return new RegExp(`\\b${plain(heroOf(last.n).name).split(/[^a-z0-9]+/).filter(Boolean).join('[^a-z0-9]*')}\\b`).test(plain(text))
    },
    /** Whether there is a card nobody has named yet. */
    isUnnamed: chat => Boolean(data[chat]?.on) && isCurrent(data[chat].last) && !data[chat].last.by,
    /** Swaps who is showing right now. For tests. */
    force(chat, n) { data[chat].last.n = n },
    /** Whether claiming would mean anything right now. */
    isOpen: chat => Boolean(data[chat]?.on) && isCurrent(data[chat].last),

    card: (chat, ids, n) => has(playerOf(chat, ids), n) ?? null,
    owners: (chat, n) => (data[chat]?.players ?? []).filter(player => has(player, n)).map(({ name }) => name),
    nameOf: (chat, ids) => playerOf(chat, ids)?.name ?? '',
    /** Best first. */
    collection: (chat, ids) => owned(playerOf(chat, ids)).sort((a, b) => b.hero.stars - a.hero.stars || b.level - a.level || a.hero.name.localeCompare(b.hero.name)),
    /** Every hero someone has in any group, each once and at its best level. */
    everywhere(ids) {
      const best = new Map()
      for (const chat of Object.keys(data)) for (const card of owned(playerOf(chat, ids))) if (card.level > (best.get(card.hero)?.level ?? 0)) best.set(card.hero, card)
      return [...best.values()]
    },
    /** How many strong heroes are in the best deck someone has in any group. */
    royals: ids => Math.max(0, ...Object.keys(data).map(chat => playerOf(chat, ids)).map(player => (player?.deck ?? []).filter(n => has(player, n) && heroOf(n)?.stars >= 5).length)),
    ranking: chat => (data[chat]?.players ?? []).map(player => {
      const cards = owned(player)
      return { name: player.name, ids: player.ids, unique: cards.length, score: cards.reduce((sum, { hero, level }) => sum + hero.stars ** 2 + (level - 1) * hero.stars, 0) }
    }).filter(({ unique }) => unique).sort((a, b) => b.score - a.score),

    sell(chat, ids, n) {
      const player = playerOf(chat, ids)
      if (!has(player, n)) return null
      take(player, n)
      store.save()
      const { price } = TIERS[heroOf(n).stars]
      return { price, balance: coins.add(chat, ids, price), left: has(player, n)?.count ?? 0 }
    },
    /** A spare copy and some coins make a card better. Returns { error } or { level, cost }. */
    upgrade(chat, ids, n) {
      const card = has(playerOf(chat, ids), n)
      if (!card) return { error: 'missing' }
      if (card.level >= MAX_LEVEL) return { error: 'max' }
      if (card.count < 2) return { error: 'spare' }
      const cost = upgradeCost(heroOf(n), card.level)
      if (coins.balance(chat, ids) < cost) return { error: 'coins', cost }
      coins.add(chat, ids, -cost)
      card.count--
      card.level++
      store.save()
      return { level: card.level, cost }
    },
    /** Buys a pack. Returns { error } or { cards, left }, where the last card is always a good one. */
    openPack(chat, ids, name) {
      const day = today(), player = playerOf(chat, ids), opened = player?.packs?.day === day ? player.packs.count : 0
      if (opened >= PACK.perDay) return { error: 'enough' }
      if (coins.balance(chat, ids) < PACK.price) return { error: 'coins' }
      coins.add(chat, ids, -PACK.price)
      const buyer = open(chat, ids, name)
      buyer.packs = { day, count: opened + 1 }
      const found = []
      while (found.length < PACK.cards) {
        const stars = rollStars(found.length === PACK.cards - 1 ? PACK.sure : 1), tier = HEROES.filter(hero => hero.stars === stars && !found.some(({ hero: other }) => other === hero)), hero = tier[random(tier.length)]
        const isNew = !has(buyer, hero.n), { count, level } = give(buyer, hero.n)
        found.push({ hero, count, level, isNew })
      }
      store.save()
      return { cards: found, left: PACK.perDay - opened - 1 }
    },
    /** Asks to be told when a hero shows up, or takes that back. */
    wish(chat, ids, name, n) {
      const player = open(chat, ids, name)
      if (player.wishes.includes(n)) player.wishes = player.wishes.filter(other => other !== n)
      else if (player.wishes.length >= MAX_WISHES) return { error: 'full', wishes: player.wishes }
      else player.wishes.push(n)
      store.save()
      return { on: player.wishes.includes(n), wishes: player.wishes }
    },
    wishes: (chat, ids) => playerOf(chat, ids)?.wishes ?? [],

    offer(chat, from, to, give, want) { offers.set(`${chat} ${personOf(allOf(chat, to))}`, { from, to, give, want, at: now() }) },
    /** Whether someone still has another person's offer to answer. */
    hasOffer(chat, to, from) { const offer = offers.get(`${chat} ${personOf(allOf(chat, to))}`); return Boolean(offer) && now() - offer.at <= OFFER_MS && !offer.from.some(id => from.includes(id)) },
    /** Whether the last thing someone was asked is a fight and not a trade. */
    askedToFight(chat, ids) { const key = `${chat} ${personOf(allOf(chat, ids))}`; return (invites.get(key)?.at ?? 0) > (offers.get(key)?.at ?? 0) },
    /** Settles the offer made to someone. `done` tells whether the cards really changed hands. */
    settle(chat, ids, yes) {
      const key = allOf(chat, ids).map(id => `${chat} ${id}`).find(key => offers.has(key)), offer = offers.get(key)
      offers.delete(key)
      if (!offer || now() - offer.at > OFFER_MS) return null
      const from = playerOf(chat, offer.from), to = playerOf(chat, offer.to)
      // Either card may have been sold or traded since.
      if (!yes || !has(from, offer.give) || !has(to, offer.want)) return { ...offer, done: false }
      take(from, offer.give)
      take(to, offer.want)
      give(from, offer.want)
      give(to, offer.give)
      store.save()
      for (const player of [from, to]) mark(chat, player.ids, player.name, 'cardTrades')
      return { ...offer, done: true, names: [from.name, to.name] }
    },

    market: chat => data[chat]?.market ?? [],
    /** Puts a copy up for sale. It leaves the collection until it's sold or taken back. */
    list(chat, ids, n, price) {
      const player = playerOf(chat, ids), here = world(chat)
      if (!has(player, n)) return { error: 'missing' }
      if (!(price >= 1 && price <= MAX_PRICE)) return { error: 'price' }
      if (here.market.filter(({ seller }) => player.ids.includes(seller)).length >= MAX_LISTINGS) return { error: 'full' }
      const { count, level } = player.cards[n]
      take(player, n)
      const listing = { id: here.listing++, n, price, seller: personOf(player.ids), name: player.name, ...(count === 1 && level > 1 && { level }) }
      here.market.push(listing)
      store.save()
      return listing
    },
    /** Buys a listing, or takes back one's own. */
    buy(chat, ids, name, id) {
      const here = world(chat), listing = here.market.find(each => each.id === id)
      if (!listing) return { error: 'missing' }
      const own = ids.includes(listing.seller) || playerOf(chat, ids)?.ids.includes(listing.seller)
      if (!own && coins.balance(chat, ids) < listing.price) return { error: 'coins', price: listing.price }
      if (!own) {
        // Otherwise a cheap card for a lot of coins would be a way around the limit on /give.
        const { wait, left, owes } = coins.handing(chat, ids, today())
        if (owes) return { error: 'owes', owes }
        // Their day starts now, also when they never used a coin before.
        if (wait) { coins.set(chat, ids, {}); return { error: 'new', wait } }
        if (listing.price > left) return { error: 'limit', price: listing.price, left }
        coins.pass(chat, ids, allOf(chat, [listing.seller]), listing.price, today())
      }
      here.market = here.market.filter(each => each !== listing)
      const card = give(open(chat, ids, name), listing.n)
      // Their own comes back the way it was.
      if (own) card.level = Math.max(card.level, listing.level ?? 1)
      store.save()
      return { ...listing, own }
    },

    /** Chooses the three that fight. Returns the squad, or null when one of them isn't theirs. */
    setSquad(chat, ids, numbers) {
      const player = playerOf(chat, ids), squad = [...new Set(numbers)]
      if (squad.length !== SQUAD || !squad.every(n => has(player, n))) return null
      player.squad = squad
      store.save()
      return squad
    },
    squad: (chat, ids) => { const player = playerOf(chat, ids); return player ? squadOf(player).map(n => ({ hero: heroOf(n), level: has(player, n).level })) : [] },

    /** The cards someone shows off: the ones they chose, or their best while they haven't. */
    deck(chat, ids) {
      const player = playerOf(chat, ids)
      if (!player) return []
      const chosen = player.deck?.length ? player.deck.filter(n => has(player, n)) : this.collection(chat, ids).slice(0, DECK).map(({ hero }) => hero.n)
      return chosen.map(n => ({ hero: heroOf(n), level: has(player, n).level }))
    },
    /** Whether they picked it themselves. */
    hasDeck: (chat, ids) => Boolean(playerOf(chat, ids)?.deck?.length),
    /** Returns { missing } with the first one they don't own, { full } when it's too many, or { deck }. No numbers empties it. */
    setDeck(chat, ids, numbers) {
      const player = playerOf(chat, ids), deck = [...new Set(numbers)], missing = deck.find(n => !has(player, n))
      if (missing !== undefined || !player) return { missing: missing ?? 0 }
      if (deck.length > DECK) return { full: true }
      player.deck = deck
      store.save()
      return { deck }
    },

    isBusy: chat => duels.has(chat),
    invite(chat, from, to) { invites.set(`${chat} ${personOf(allOf(chat, to))}`, { from, at: now() }) },
    /** Says no to a fight. Returns whether there was one to say no to. */
    refuse(chat, ids) { const key = `${chat} ${personOf(allOf(chat, ids))}`, at = invites.get(key)?.at ?? -Infinity; invites.delete(key); return now() - at <= OFFER_MS },
    /** Begins the fight someone was asked for, or returns null. `say.tooSlow` words what happens when a player goes quiet. */
    accept(chat, ids, say) {
      const key = allOf(chat, ids).map(id => `${chat} ${id}`).find(key => invites.has(key)), invite = invites.get(key)
      invites.delete(key)
      if (!invite || now() - invite.at > OFFER_MS || duels.has(chat)) return null
      const players = [invite.from, ids].map(each => ({ ids: allOf(chat, each), name: playerOf(chat, each)?.name ?? '', squad: this.squad(chat, each), won: 0 }))
      if (players.some(({ squad }) => squad.length < SQUAD)) return null
      // Whoever was challenged picks first, and in the last round too. The challenger chose the fight, after all.
      const duel = { players, round: 0, picker: 1, count: 0, say }
      duels.set(chat, duel)
      watch(chat, duel, say)
      return duel
    },
    duel: chat => duels.get(chat) ?? null,
    isInput(chat, ids, text) {
      const duel = duels.get(chat)
      return Boolean(duel) && /^\s*[1-6]\s*$/.test(text) && duel.players[duel.picker].ids.some(id => ids.includes(id))
    },
    /**
     * Compares one number of both cards, like in top trumps. Returns the round, with `over` once it's decided.
     * After three rounds without a winner, the stronger squad takes it.
     */
    pick(chat, ids, text) {
      if (!this.isInput(chat, ids, text)) return null
      const duel = duels.get(chat), stat = Number(text.trim()) - 1, { players, round } = duel
      const cards = players.map(({ squad }) => squad[round]), values = cards.map(({ hero, level }) => statsAt(hero, level)[stat])
      const winner = values[0] === values[1] ? null : values[0] > values[1] ? 0 : 1
      if (winner !== null) players[winner].won++
      duel.round++
      duel.picker = 1 - duel.picker
      const result = { stat, cards, values, winner: winner === null ? null : players[winner].name, players, over: null }
      const [a, b] = players
      if (a.won === 2 || b.won === 2 || duel.round === SQUAD) {
        const strength = ({ squad }) => squad.reduce((sum, { hero, level }) => sum + total(hero, level), 0)
        const lead = a.won - b.won || strength(a) - strength(b), first = lead ? lead > 0 : random(2) === 0
        result.byStrength = a.won === b.won && lead !== 0
        result.byLuck = !lead
        result.over = first ? endDuel(chat, a, b) : endDuel(chat, b, a)
      } else watch(chat, duel, duel.say)
      return result
    },
    giveUp(chat, ids) {
      const duel = duels.get(chat), loser = duel?.players.find(player => player.ids.some(id => ids.includes(id)))
      return loser ? endDuel(chat, duel.players.find(player => player !== loser), loser) : null
    }
  }
}
