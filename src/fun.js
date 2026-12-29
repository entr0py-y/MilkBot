import { pictured } from './board.js'
import { createHash, randomInt } from 'node:crypto'
import { dayOf } from './activity.js'
import { duration } from './afk.js'
import { buildRecap, shortDate } from './recap.js'
import { isQuotable, quotePicture } from './quote.js'
import { stonePicture } from './stoneart.js'
import { findStone } from './stones.js'
import { LINES } from './voice.js'

const MAX_REASON = 80
const LISTED = 5

export const oneOf = list => list[randomInt(list.length)]
export const pickRandom = (list, count) => {
  const left = [...list]
  return Array.from({ length: Math.min(count, left.length) }, () => left.splice(randomInt(left.length), 1)[0])
}
export const tag = id => `@${id.split('@')[0]}`

/** The same two people always get the same score, whoever asks and in whatever order. */
export const shipScore = (a, b) => createHash('sha256').update([a, b].sort().join('+')).digest().readUInt32BE(0) % 101

/** The commands that are just for fun. Only /quote asks the AI, whether the message is fit to be a sticker. */
export function funCommands({ request, args, chatId, send, say, chat, state, activity, coins, judgeQuote, postSticker, stones, mark = () => {} }) {
  const { sender, targets = [], quotedText, quotedAuthor = [], quotedKey, name = '' } = request
  const nameOf = ids => activity.nameOf(chatId, ids)

  return {
    /** A message as a picture. "/quote sticker" makes a sticker of it instead. */
    async quote() {
      const seen = quotedKey?.id ? chat.seen?.(quotedKey.id) : null, raw = seen?.text || quotedText
      if (!raw) return say(LINES.quoteHow)
      // Tags arrive as bare numbers, which nobody wants to read or have shown around.
      const text = raw.replace(/@(\d{8,})/g, (_, number) => `@${chat.me?.some(id => id.startsWith(`${number}@`)) ? chat.botName : nameOf([`${number}@lid`, `${number}@s.whatsapp.net`]) || 'someone'}`)
      if (!isQuotable(text)) return say(LINES.quoteHow)
      // Who wrote it is what the bot saw. The reply only says so itself, and a changed app can name anyone in there.
      const author = seen?.ids ?? quotedAuthor, own = quotedKey?.fromMe && !seen
      const who = own ? chat.botName : author.some(id => sender.includes(id)) ? name : (seen ? '' : request.quotedName) || nameOf(author)
      // Without an answer it isn't made: a picture can't be taken back once people have saved it.
      const [verdict, photo] = await Promise.all([
        judgeQuote(raw).catch(error => { console.error('Could not check a quote:', error.message); return 'unsure' }),
        author.length ? chat.photoOf(author[0]) : null
      ])
      if (verdict !== 'ok') return say(LINES.quoteNo[verdict])

      const sticker = /^stickers?$/i.test(args), changed = seen && quotedText.trim() !== seen.text.trim()
      const time = seen ? `${seen.edited ? 'edited  ' : ''}${new Date(seen.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true })}` : ''
      const note = own ? '' : (changed ? LINES.quoteChanged : seen ? LINES.quoteSeen : LINES.quoteUnseen)(chat.botName)
      const draw = photo => quotePicture({ name: who || 'someone', text, photo, time, note, sticker, getEmoji: chat.getEmoji })
      let picture
      try {
        // A broken profile picture shouldn't cost the whole thing.
        picture = await draw(photo).catch(error => photo && !error.letters && !error.emoji ? draw(null) : Promise.reject(error))
      } catch (error) {
        console.error('Quote failed:', error.message)
        return say(error.emoji ? LINES.quoteEmoji : LINES.quoteCant)
      }
      mark(chatId, sender, name, 'quotes')
      if (sticker) return postSticker(picture)
      // Hung onto the real message, so tapping it jumps there and anyone can see for themselves.
      await (seen ? chat.sendOnto(quotedKey, seen.text, { image: picture }) : send({ image: picture }))
    },

    async ship() {
      if (!chat.isGroup) return say(LINES.groupsOnly)
      const targets = request.tagsMe ? [...request.targets, chat.me[0]] : request.targets ?? []
      if (targets.length > 2) return say(LINES.shipHow)
      const group = await chat.group()
      const real = id => group.find(id) ?? id
      let pair
      if (targets.length) pair = [targets.length === 2 ? targets[0] : sender[0], targets.at(-1)].map(real)
      else if (args) return say(LINES.shipHow)
      else pair = pickRandom(group.members, 2)
      if (pair.length < 2) return say(LINES.tooFew)
      if (pair[0] === pair[1]) return say(LINES.shipSelf)
      const score = shipScore(...pair)
      const { lines } = LINES.shipped.find(({ from }) => score >= from)
      const line = oneOf(lines)
      await send(await pictured({ text: `${tag(pair[0])} + ${tag(pair[1])}\n*${score}%* ${line}`, mentions: pair }, chat.draw, { kind: 'pair', ids: pair, names: pair.map(id => nameOf([id])), score, line }))
    },

    async top() {
      if (!chat.isGroup) return say(LINES.groupsOnly)
      const ranking = activity.ranking(chatId, (await chat.group()).people)
      const active = ranking.filter(({ count }) => count)
      if (active.length < 2) return say(LINES.topEmpty)
      const mentions = []
      const show = ids => nameOf(ids) || (mentions.push(ids[0]), tag(ids[0]))
      const lines = active.slice(0, LISTED).map(({ ids, count }, index) => `${index + 1}. ${show(ids)} *${count}*`)
      // With several people equally silent, a random one gets the title.
      const least = ranking.at(-1).count
      const rest = ranking.slice(LISTED).filter(({ count }) => count === least)
      if (rest.length) {
        const [ghost] = oneOf(rest).ids
        mentions.push(ghost)
        lines.push('', LINES.ghost(tag(ghost), least))
      }
      const since = activity.since(chatId)
      await send(await pictured({ text: [LINES.topTitle(since && shortDate(since)), ...lines].join('\n'), mentions }, chat.draw, {
        title: 'biggest yappers', ids: active[0].ids,
        rows: active.slice(0, LISTED).map(({ ids, count }) => ({ name: nameOf(ids), value: count, note: 'messages' }))
      }))
    },

    /** Who was what, as one card. */
    async week() {
      if (!chat.isGroup) return say(LINES.groupsOnly)
      const { people } = await chat.group(), ranking = activity.ranking(chatId, people)
      const active = ranking.filter(({ count }) => count)
      if (active.length < 2) return say(LINES.topEmpty)
      const mentions = []
      const [rich] = people.filter(ids => coins.hasPlayed(chatId, ids)).map(ids => ({ ids, value: coins.balance(chatId, ids) })).sort((a, b) => b.value - a.value)
      const [winner] = stones?.winsRanking?.(people, 1) ?? []
      // With several people equally silent, a random one gets the title.
      const quiet = oneOf(ranking.slice(1).filter(({ count }) => count === ranking.at(-1).count))
      const rows = [
        { title: LINES.weekTalker, ids: active[0].ids, value: active[0].count },
        rich && { title: LINES.weekRich, ids: rich.ids, value: rich.value },
        winner && { title: LINES.weekWinner, ids: winner.ids, value: winner.total, name: winner.name },
        { title: LINES.weekQuiet, ids: quiet.ids, value: quiet.count }
      ].filter(Boolean).map(row => ({ ...row, name: nameOf(row.ids) || row.name }))
      const lines = rows.map(({ title, ids, name: who, value }) => `${title}: ${who || (mentions.push(ids[0]), tag(ids[0]))} *${value}*`)
      await send(await pictured({ text: [LINES.weekTitle, ...lines].join('\n'), mentions: [...new Set(mentions)] }, chat.draw, { kind: 'week', ids: active[0].ids, rows }))
    },

    async recap() {
      if (!chat.isGroup) return say(LINES.groupsOnly)
      const group = await chat.group()
      if (/^(?:on|off)$/i.test(args)) {
        if (!request.isOwner && !group.isAdmin(sender)) return say(LINES.adminsOnly)
        const off = /^off$/i.test(args)
        state.setRecap(chatId, { off })
        return say(off ? LINES.recapOff : LINES.recapOn)
      }
      const recap = buildRecap({ chat: chatId, people: group.people, activity, coins })
      await (recap ? send(recap) : say(LINES.topEmpty))
    },

    /** Who has the most stones here. */
    async stonesTop() {
      if (!chat.isGroup) return say(LINES.groupsOnly)
      const { people } = await chat.group(), ranking = stones.ranking(people).slice(0, 10)
      if (!ranking.length) return say(LINES.stoneNobody)
      return send(await pictured({ text: [LINES.stoneTop, ...ranking.map(({ name: who, count }, index) => `${index + 1}. ${who}: *${count}* 💎`)].join('\n') }, chat.draw, {
        title: 'most stones', ids: ranking[0].ids,
        rows: ranking.map(({ name: who, count }) => ({ name: who, value: count, note: count === 1 ? 'stone' : 'stones' }))
      }))
    },
    /** What someone has achieved with this bot, as stones. */
    async stones() {
      if (!chat.isGroup) return say(LINES.groupsOnly)
      const word = args.replace(/@\S+/g, ' ').trim().toLowerCase()
      if (word === 'top') return this.stonesTop()
      const { people } = await chat.group(), other = targets.length ? people.find(ids => ids.includes(targets[0])) : null, ids = other ?? sender
      if (targets.length && !other) return say(LINES.coinsNobody)
      const them = other && !other.some(id => sender.includes(id)) ? nameOf(other) || 'they' : ''
      stones.check(chatId, ids, them ? nameOf(other) : name)
      const all = stones.of(ids), count = all.filter(({ has }) => has).length
      if (word === 'list') {
        const kinds = [...new Set(all.map(({ kind }) => kind))]
        return say([LINES.stoneList(count, all.length, them), ...kinds.flatMap(kind => ['', `*${kind.toUpperCase()}*`, ...all.filter(stone => stone.kind === kind).map(stone => `${stone.has ? '💎' : '▫️'} *${stone.name}* ${stone.how}${stone.has || stone.goal === 1 ? '' : ` (${stone.at}/${stone.goal})`}`)])].join('\n'))
      }
      if (word) {
        const stone = findStone(word)
        if (!stone) return say(LINES.stoneWho)
        const { has, at, goal } = all.find(({ name: each }) => each === stone.name), owners = stones.owners(stone.name, people)
        return say(LINES.stoneOne(stone, has, at, goal, owners.slice(0, 5).join(', '), Math.max(0, owners.length - 5), them))
      }
      const who = other && !other.some(id => sender.includes(id)) ? nameOf(other) : name
      await send({ image: await stonePicture(all), caption: LINES.stoneAll(who, count, all.length) })
    },

    async afk() {
      if (!chat.isGroup) return say(LINES.groupsOnly)
      // What the bot's own phone sends looks like the bot talking, so it could never end this.
      if (sender.some(id => chat.me?.includes(id))) return say(LINES.afkOwnNumber)
      if (/^(?:off|stop|end|back)$/i.test(args)) {
        const self = state.afkIn(chatId).find(({ ids }) => ids.some(id => sender.includes(id)))
        state.clearAfk(chatId, sender)
        return say(self ? LINES.afkBack(self.name, duration((Date.now() - self.since) / 1000)) : LINES.afkNot)
      }
      const reason = [...args.replace(/@(\d+)/g, (_, number) => nameOf([`${number}@lid`, `${number}@s.whatsapp.net`]) || 'someone').replace(/\s+/g, ' ')].slice(0, MAX_REASON).join('').trim()
      state.setAfk(chatId, { ids: sender, name: name.replace(/[*_~]/g, '').trim(), reason, since: Date.now() })
      await say(LINES.afkSet(reason))
    }
  }
}
