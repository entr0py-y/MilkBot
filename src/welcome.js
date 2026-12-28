import { proto } from 'baileys'
import { tag } from './fun.js'
import { LINES } from './voice.js'

const JOINS = new Set(['GROUP_PARTICIPANT_ADD', 'GROUP_PARTICIPANT_INVITE', 'GROUP_PARTICIPANT_ADD_REQUEST_JOIN'].map(name => proto.WebMessageInfo.StubType[name]))
/** How long it waits for more people, so a whole class joining at once gets one message instead of thirty. */
const TOGETHER_MS = 8000

/** The ids of whoever joined with this notice. It's read from the notice itself, because only that says when it was. */
export const joinedIn = ({ messageStubType: type, messageStubParameters: about }) => JOINS.has(type) ? (about ?? []).flatMap(each => { try { return JSON.parse(each).id ?? [] } catch { return [] } }) : []

/** Greets people who join a group, where an admin turned that on. `isMe(id)` tells whether that's the bot itself. */
export function createWelcome({ state, tell, isMe = () => false, later = setTimeout }) {
  const waiting = new Map()
  const isOn = chat => state.isGroupOn(chat) && state.welcomeOf(chat).on
  return function joined(chat, ids) {
    const people = ids.filter(id => !isMe(id))
    if (!people.length || !isOn(chat)) return
    if (waiting.has(chat)) return people.forEach(id => waiting.get(chat).add(id))
    waiting.set(chat, new Set(people))
    later(() => {
      const mentions = [...waiting.get(chat)], tags = mentions.map(tag).join(', '), { text } = state.welcomeOf(chat)
      waiting.delete(chat)
      if (isOn(chat)) return tell(chat, { text: text ? text.replace(/\{(?:user|name)\}/gi, () => tags) : LINES.welcomeDefault(tags), mentions })
    }, TOGETHER_MS)?.unref?.()
  }
}
