import { userIds } from './trigger.js'
import { LINES } from './voice.js'

const label = ids => `@${(ids.find(id => id.endsWith('@s.whatsapp.net')) ?? ids[0]).split('@')[0]}`

/**
 * Handles /register, /unregister and /registered. The caller has already checked that the owner sent it.
 * `resolve(jid)` returns every id of a person, `findNumber(digits)` their id, or nothing if not on WhatsApp.
 */
export async function runAdmin({ request, state, send, resolve, findNumber }) {
  const { admin, number } = request
  if (admin === 'registered') {
    const users = state.users()
    if (!users.length) return send({ text: LINES.nobody })
    return send({ text: [LINES.guests, ...users.map(label)].join('\n'), mentions: users.map(ids => ids[0]) })
  }

  let targets = request.targets
  if (!targets.length && number) {
    const found = await findNumber(number)
    if (!found) return send({ text: LINES.notOnWhatsApp })
    targets = [found]
  }
  if (!targets.length) {
    return send({ text: LINES.who(admin) })
  }

  const lines = []
  const mentions = []
  for (const target of targets) {
    const ids = userIds(target, ...await resolve(target))
    mentions.push(ids[0])
    if (admin === 'register') {
      state.register(ids)
      lines.push(LINES.registered(label(ids)))
    } else {
      lines.push(state.unregister(ids) ? LINES.unregistered(label(ids)) : LINES.wasNotRegistered(label(ids)))
    }
  }
  return send({ text: lines.join('\n'), mentions })
}
