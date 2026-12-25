import { userIds } from './trigger.js'
import { LINES } from './voice.js'

const label = ids => `@${(ids.find(id => id.endsWith('@s.whatsapp.net')) ?? ids[0]).split('@')[0]}`

/**
 * Handles /register, /unregister and /registered, for people and whole groups. The caller has already checked that the owner sent it.
 * `group` is the group it was sent in, if any.
 * `resolve(jid)` returns every id of a person, `findNumber(digits)` their id, or nothing if not on WhatsApp.
 */
export async function runAdmin({ request, group, state, send, resolve, findNumber }) {
  const { admin, number } = request
  if (admin === 'registered') {
    const users = state.users()
    const groups = state.groups()
    const text = [
      LINES.guests, ...(users.length ? users.map(label) : [LINES.nobody]), '',
      LINES.groups, ...(groups.length ? groups.map(({ name, language }) => `${name} (${language ?? 'english'})`) : [LINES.noGroups])
    ].join('\n')
    return send({ text, mentions: users.map(ids => ids[0]) })
  }

  if (request.wholeGroup) {
    if (admin === 'register') {
      const language = request.language ?? 'english'
      state.addGroup(group.jid, group.name, language)
      return send({ text: LINES.groupOn(language) })
    }
    state.removeGroup(group.jid)
    return send({ text: LINES.groupOff(group.name) })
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
