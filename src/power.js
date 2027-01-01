import { evaluate, readMessage, userIds, withoutTag } from './trigger.js'
import { LINES } from './voice.js'

/** Someone who keeps trying hears about the maintenance once in this long, so the bot doesn't flood a chat. */
const SAY_AGAIN_MS = 20_000

/** /switchoff and /switchon. Looks at a message before anything else does. */
export function createPower({ state, now = Date.now }) {
  const told = new Map()

  /** Null when the message goes on as usual. Otherwise it ends here, with `text` to answer it with, if there is any. */
  return function check({ key, message, me, owner = [], ...known }) {
    const chat = key.remoteJid ?? '', isGroup = chat.endsWith('@g.us')
    const { text } = readMessage(message), mine = userIds(me.id, me.lid)
    const sender = isGroup ? userIds(key.participant, key.participantAlt) : userIds(chat, key.remoteJidAlt)
    const isBoss = !key.fromMe && sender.some(id => owner.includes(id))
    // The owner's own number and what the bot itself sends are never held back. Only the owner's number flips the switch.
    const turn = isBoss && /^\/switch(on|off)$/i.exec(withoutTag(text, mine).trim())?.[1].toLowerCase()
    if (turn) {
      state.setOff(turn === 'off')
      told.clear()
      return { text: turn === 'off' ? LINES.switchedOff : LINES.switchedOn }
    }
    if (isBoss || key.fromMe || !state.isOff()) return null

    // Only someone who'd get an answer otherwise, and only when it's for the bot: a command, a tag, or anything in private.
    const request = evaluate({ key, message, me, owner, ...known })
    if (!request?.allowed || !(request.command || request.unknown || request.mentioned || (!isGroup && request.addressed))) return {}
    const who = `${chat} ${sender[0]}`
    if (now() - (told.get(who) ?? -Infinity) < SAY_AGAIN_MS) return {}
    told.set(who, now())
    return { text: LINES.maintenance }
  }
}
