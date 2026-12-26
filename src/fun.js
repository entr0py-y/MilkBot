import { createHash, randomInt } from 'node:crypto'
import { dayOf } from './activity.js'
import { buildRecap, shortDate } from './recap.js'
import { isQuotable, quotePicture } from './quote.js'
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
export function funCommands({ request, args, chatId, send, say, chat, state, activity, coins, judgeQuote, postSticker }) {
  const { sender, targets = [], quotedText, quotedAuthor = [], quotedKey, name = '' } = request
  const nameOf = ids => activity.nameOf(chatId, ids)

  return {
    /** A message as a picture. "/quote sticker" makes a sticker of it instead. */
    async quote() {
      const seen = quotedKey?.id ? chat.seen?.(quotedKey.id) : null, raw = seen?.text || quotedText
      if (!raw) return say(LINES.quoteHow)
      // Tags arrive as bare numbers, which nobody wants to read or have shown around.
      const text = raw.replace(/@(\d{8,})/g, (_, number) => `@${nameOf([`${number}@lid`, `${number}@s.whatsapp.net`]) || 'someone'}`)
      if (!isQuotable(text)) return say(LINES.quoteHow)
      const author = seen?.ids ?? quotedAuthor, own = quotedKey?.fromMe
      const who = own ? chat.botName : author.some(id => sender.includes(id)) ? name : request.quotedName || nameOf(author)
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
      if (sticker) return postSticker(picture)
      // Hung onto the real message, so tapping it jumps there and anyone can see for themselves.
      await (seen ? chat.sendOnto(quotedKey, seen.text, { image: picture }) : send({ image: picture }))
    },

    async ship() {
      if (!chat.isGroup) return say(LINES.groupsOnly)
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
      await send({ text: `${tag(pair[0])} + ${tag(pair[1])}\n*${score}%* ${oneOf(lines)}`, mentions: pair })
    },

    async couple() {
      if (!chat.isGroup) return say(LINES.groupsOnly)
      const { members } = await chat.group()
      if (members.length < 2) return say(LINES.tooFew)
      const today = dayOf(Date.now())
      const last = state.coupleOf(chatId)
      if (last?.day === today && last.pair.every(id => members.includes(id))) {
        // They were already tagged once today. Asking again shouldn't ping them every time.
        const names = last.pair.map(id => nameOf([id]))
        return send(names.every(Boolean) ? { text: LINES.coupleStill(...names) } : { text: LINES.coupleStill(...last.pair.map(tag)), mentions: last.pair })
      }
      const pair = pickRandom(members, 2)
      state.setCouple(chatId, { day: today, pair })
      await send({ text: oneOf(LINES.coupleNew)(...pair.map(tag)), mentions: pair })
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
      await send({ text: [LINES.topTitle(since && shortDate(since)), ...lines].join('\n'), mentions })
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

    async afk() {
      if (!chat.isGroup) return say(LINES.groupsOnly)
      const reason = args.replace(/\s+/g, ' ').slice(0, MAX_REASON).trim()
      state.setAfk(chatId, { ids: sender, name: name.replace(/[*_~]/g, '').trim(), reason, since: Date.now() })
      await say(LINES.afkSet(reason))
    }
  }
}
