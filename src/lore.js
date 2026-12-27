import { randomInt } from 'node:crypto'
import { LINES } from './voice.js'

const MOST = 500
const MAX_LETTERS = 600
const LISTED = 10
/** How long until /whosaid may ask about the same one again. */
const REST_MS = 60 * 24 * 60 * 60_000

const same = (ids, others) => ids.some(id => others.includes(id))
/** Whether there's a phone, card or ID number in a text. Dates, "1000000 iq" and lists of marks are fine. The AI looks for the rest. */
const hasLongNumber = text => (text.replace(/@\d+/g, '').replace(/\d{1,4}([-/.])\d{1,2}\1\d{1,4}/g, '').match(/\d{3,}(?:[\s-]\d{3,})*/g) ?? []).some(run => run.replace(/\D/g, '').length >= 9 && !/0{5}$/.test(run))
/** The bot's own post of a line, and its number. */
const POSTED = /^📜 \*?LORE #(\d+)/

/** The messages a group wants to remember. Only what someone saved on purpose is kept, and whoever wrote it can take it out again. */
export function createLore({ store, now = Date.now, random = randomInt }) {
  const { data } = store
  const linesOf = chat => data[chat]?.lines ?? []
  /** Which ones each group saw lately. A restart may bring one back early, which is fine. */
  const shown = new Map()

  return {
    /** Saves one and returns { n }, with `isOld` when it's in there already. Null when there's no room left. */
    add(chat, { id, ids, name, text, at, by, checked }) {
      const group = data[chat] ??= { next: 1, lines: [] }
      const old = group.lines.find(line => (id && line.id === id) || (line.text === text && same(line.ids, ids)))
      if (old) return { n: old.n, isOld: true }
      if (group.lines.length >= MOST) return null
      const line = { n: group.next++, id, ids, name, text, at, by, checked, saved: now() }
      group.lines.push(line)
      store.save()
      return { n: line.n }
    },
    find: (chat, n) => linesOf(chat).find(line => line.n === n) ?? null,
    /** The one that was made from a message, or null. */
    of: (chat, id) => linesOf(chat).find(line => line.id === id) ?? null,
    /** A random one that didn't come up lately, or null. With `author`, one of theirs. */
    pick(chat, author = null) {
      const all = linesOf(chat).filter(({ ids }) => !author || same(ids, author)), recent = shown.get(chat) ?? []
      if (!all.length) return null
      const fresh = all.filter(({ n }) => !recent.includes(n)), line = (fresh.length ? fresh : all)[random(fresh.length || all.length)]
      shown.set(chat, [...recent.filter(n => n !== line.n), line.n].slice(-Math.floor(linesOf(chat).length * 0.8)))
      return line
    },
    latest: chat => linesOf(chat).slice(-LISTED).reverse(),
    count: chat => linesOf(chat).length,
    remove(chat, n) {
      const group = data[chat]
      group.lines = group.lines.filter(line => line.n !== n)
      store.save()
    },
    /** Someone deleted the message for everyone, or its writer changed it, so it shouldn't live on here either. */
    forget(chat, id, writer = null) {
      const line = this.of(chat, id)
      if (line && (!writer || same(line.ids, writer))) this.remove(chat, line.n)
    },
    /** The ones /whosaid can ask about: the bot saw them being written, and they didn't come up there lately. */
    riddles: chat => linesOf(chat).filter(({ checked, asked = -Infinity }) => checked && now() - asked > REST_MS),
    asked(chat, id) {
      const line = this.of(chat, id)
      if (line) { line.asked = now(); store.save() }
    }
  }
}

/** /lore, on its own for a random one, and as a reply to save that message. Saving asks the AI whether the message is fit to be kept, like /quote. */
export function loreCommands({ request, args, chatId, say, chat, activity, lore, whoSaid, judgeQuote }) {
  const { sender, isOwner, name = '', quotedKey, quotedText, quotedAuthor = [], targets = [] } = request
  const nameOf = ids => activity.nameOf(chatId, ids)
  /** /whosaid may be asking about one of these right now. */
  const isRiddle = () => Boolean(whoSaid?.isOn(chatId))
  const show = line => {
    if (isRiddle()) return say(LINES.finishFirst('whosaid'))
    const text = LINES.loreShow(line, line.checked)
    // Hung onto the real message, so anyone can look it up. One the bot didn't see itself would only look real.
    return line.checked ? chat.sendOnto({ id: line.id, fromMe: false, participant: line.ids[0] }, line.text, { text }) : say(text)
  }

  async function save() {
    // What the bot saw itself counts, not what the reply says about it.
    const seen = chat.seen(quotedKey.id), own = quotedKey.fromMe && !seen, raw = seen?.text || quotedText
    if (seen?.deleted) return say(LINES.loreDeleted)
    if (!raw?.trim()) return say(LINES.loreHow)
    if (raw.length > MAX_LETTERS) return say(LINES.loreLong)
    if (hasLongNumber(raw)) return say(LINES.loreNo.private)
    const verdict = await judgeQuote(raw).catch(error => { console.error('Could not check a line of lore:', error.message); return 'unsure' })
    if (verdict !== 'ok') return say(LINES.loreNo[verdict])
    // That took a moment, and they may have changed their mind.
    if (seen && (seen.deleted || seen.text !== raw)) return say(LINES.loreDeleted)
    const ids = own ? chat.me : seen?.ids ?? quotedAuthor, isMine = same(ids, sender)
    const saved = lore.add(chatId, {
      id: quotedKey.id, ids, name: (own ? chat.botName : isMine ? name : (seen ? '' : request.quotedName) || nameOf(ids)) || 'someone',
      // Tags arrive as bare numbers.
      text: raw.replace(/@(\d{8,})/g, (_, number) => `@${nameOf([`${number}@lid`, `${number}@s.whatsapp.net`]) || 'someone'}`),
      at: seen?.at ?? Date.now(), by: sender, checked: Boolean(seen)
    })
    if (!saved) return say(LINES.loreFull)
    return say(saved.isOld ? LINES.loreAlready(saved.n) : isMine ? LINES.loreOwn(saved.n) : LINES.loreSaved(saved.n))
  }

  return {
    async lore() {
      if (!chat.isGroup) return say(LINES.groupsOnly)
      const word = args.trim().toLowerCase(), isRemoval = /^(?:delete|remove|del)\b/.test(word), posted = quotedKey?.fromMe ? POSTED.exec(quotedText)?.[1] : null
      // "/lore delete" as a reply is about that message, or about the line the bot brought back in it.
      const number = /^(?:(?:delete|remove|del)\s*)?#?(\d{1,6})$/.exec(word)?.[1] ?? (isRemoval && quotedKey ? posted ?? lore.of(chatId, quotedKey.id)?.n : null)
      if (word === 'help' || (isRemoval && !quotedKey && !number)) return say(LINES.loreHelp)
      if (word === 'list') return say(isRiddle() ? LINES.finishFirst('whosaid') : lore.count(chatId) ? LINES.loreList(lore.latest(chatId), lore.count(chatId)) : LINES.loreEmpty)
      if (number) {
        const line = lore.find(chatId, Number(number))
        if (!line) return say(LINES.loreNone(Number(number)))
        if (!isRemoval) return show(line)
        if (!isOwner && !same(line.ids, sender) && !same(line.by, sender) && !(await chat.group()).isAdmin(sender)) return say(LINES.loreNotYours)
        lore.remove(chatId, line.n)
        return say(LINES.loreRemoved(line.n))
      }
      if (isRemoval) return say(LINES.loreNotSaved)
      // Without a tag, everything else behind it is just a comment: "/lore this one".
      const isTag = /@\d/.test(word)
      if (quotedKey && !isTag && !posted) return save()
      if (word && !isTag && !quotedKey) return say(LINES.loreHelp)
      const author = isTag && targets.length ? (await chat.group()).people.find(ids => ids.includes(targets[0])) ?? targets : null
      const line = lore.pick(chatId, author)
      return line ? show(line) : say(author ? LINES.loreNobody : LINES.loreEmpty)
    }
  }
}
