import { tag } from './fun.js'
import { LINES } from './voice.js'

const DIVORCE = 2000
const clean = name => (name ?? '').replace(/[*_~`]/g, '').trim()
const show = ({ ids, name }) => clean(name) || 'someone'

/** What a group hears when someone has answered a proposal. */
export function answerLine({ result, from, to }) {
  if (result === 'gone') return { text: LINES.marryGone }
  return { text: result === 'married' ? LINES.married(tag(from.ids[0]), tag(to.ids[0])) : LINES.marryNo(tag(to.ids[0]), show(from)), mentions: result === 'married' ? [from.ids[0], to.ids[0]] : [to.ids[0]] }
}

/** /marry and /divorce. A marriage belongs to the group it happened in. */
export function marryCommands({ request, args, chatId, send, say, chat, activity, coins, people }) {
  const { sender, targets = [], name = '' } = request
  return {
    async marry() {
      if (!chat.isGroup) return say(LINES.groupsOnly)
      const said = /^(yes|no)$/i.exec(args.trim())?.[1].toLowerCase()
      if (said) {
        const answered = people.answer(chatId, sender, said === 'yes', undefined, clean(name))
        return answered ? send(answerLine(answered)) : say(LINES.marryNone)
      }
      const group = await chat.group(), idsOf = id => group.people.find(ids => ids.includes(id)), me = idsOf(sender[0]) ?? sender
      const own = people.spouseOf(chatId, me, group.people)
      if (!targets.length) {
        if (request.tagsMe) return say(LINES.marryBot)
        return say(own ? LINES.marryStatus(show(own), new Date(own.since).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })) : LINES.marryHow)
      }
      const them = idsOf(targets[0])
      if (!them) return say(LINES.coinsNobody)
      if (them.some(id => me.includes(id))) return say(LINES.marrySelf)
      if (own) return say(LINES.marryAlready(show(own)))
      const theirs = people.spouseOf(chatId, them, group.people)
      if (theirs) return send({ text: LINES.marryTaken(tag(them[0]), show(theirs)), mentions: [them[0]] })
      const post = chat.inGame ?? send, sent = await post({ text: LINES.marryAsk(tag(them[0]), clean(name) || 'someone'), mentions: [them[0]] })
      if (sent?.key?.id) people.propose(chatId, sent.key.id, { ids: me, name: clean(name) }, { ids: them, name: activity.nameOf(chatId, them) })
    },
    async divorce() {
      if (!chat.isGroup) return say(LINES.groupsOnly)
      const { people: members = [] } = await chat.group(), me = members.find(ids => ids.some(id => sender.includes(id))) ?? sender
      const own = people.spouseOf(chatId, me, members)
      if (!own) return say(LINES.divorceNone)
      const has = coins.balance(chatId, sender)
      if (has < DIVORCE) return say(LINES.divorcePoor(DIVORCE, has))
      coins.add(chatId, sender, -DIVORCE, 'divorce')
      people.divorce(chatId, me, members)
      await say(LINES.divorced(show(own), DIVORCE))
    }
  }
}
