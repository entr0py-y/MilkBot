import { userIds } from './trigger.js'
import { LINES } from './voice.js'

/** The same id that goes into `mentions`, or WhatsApp shows a bare number instead of the name. */
const label = ids => `@${ids[0].split('@')[0]}`

const plainLabel = ids => {
  const phone = ids.find(id => id.endsWith('@s.whatsapp.net'))
  return phone ? `+${phone.split('@')[0]}` : LINES.hiddenNumber
}
const MAX_LISTED = 30

/**
 * Handles /register, /unregister and /registered, for people and whole groups. The caller has already checked that the owner sent it.
 * `group` is the group it was sent in, if any.
 * `resolve(jid)` returns every id of a person, `findNumber(digits)` their id, or nothing if not on WhatsApp.
 */
export async function runAdmin({ request, chatId, group, state, send, resolve, findNumber, cards }) {
  const { admin, number } = request
  if (admin === 'registered') {
    const users = state.users()
    const groups = state.groups()
    // The list has phone numbers in it, so a group only gets the count.
    if (group) return send({ text: LINES.registeredCount(users.length, groups.length) })
    const text = [
      LINES.guests, ...(users.length ? users.slice(0, MAX_LISTED).map(plainLabel) : [LINES.nobody]), ...(users.length > MAX_LISTED ? [LINES.andMore(users.length - MAX_LISTED)] : []), '',
      LINES.groups, ...(groups.length ? state.coded().map(({ jid, name, language, code }) => `*g${code}* ${name} (${language ?? 'english'}${state.isWeeb(jid) ? ', weeb' : ''})`) : [LINES.noGroups])
    ].join('\n')
    // Not as real tags: that would notify everyone on the list.
    return send({ text })
  }

  const hello = language => LINES.intro(language, !state.isOpen(group.jid) && !(group.members ?? []).some(ids => state.isRegistered(ids)))

  if (request.card) {
    if (!group) return send({ text: LINES.groupsOnly })
    if (request.card === 'off') {
      const wasOn = cards.isOn(group.jid)
      cards.turnOff(group.jid)
      return send({ text: wasOn ? LINES.cardStopped : LINES.cardOff })
    }
    // Cards can only be sent where the bot may talk at all.
    const isNew = !state.isGroupOn(group.jid)
    if (isNew) state.addGroup(group.jid, group.name)
    cards.turnOn(group.jid)
    return send({ text: `${isNew ? `${hello('english')}\n\n` : ''}${LINES.cardStarted}` })
  }

  if (request.everyone) {
    if (!group) return send({ text: LINES.groupsOnly })
    if (admin === 'unregister') return send({ text: LINES.allUnregistered(state.unregisterAll(group.members)) })
    const added = state.registerAll(group.members)
    return send({ text: LINES.allRegistered(group.members.length, added, state.isGroupOn(group.jid)) })
  }

  // "/unregister hinglish" only undoes that one setting. The chat itself stays registered.
  if (admin === 'unregister' && (request.language || request.weeb)) {
    if (group && !state.isGroupOn(group.jid)) return send({ text: LINES.notOnHere })
    const lines = []
    if (request.language) {
      const current = state.languageOf(chatId)
      const undo = current !== 'english' && [current, 'language'].includes(request.language)
      if (undo) state.setLanguage(chatId, 'english')
      lines.push(undo ? LINES.languageSet.english : LINES.languageNow(current))
    }
    if (request.weeb) {
      state.setWeeb(chatId, false)
      lines.push(LINES.weebOff)
    }
    return send({ text: lines.join('\n') })
  }

  if (request.wholeGroup) {
    if (admin === 'register') {
      const isNew = !state.isGroupOn(group.jid)
      state.addGroup(group.jid, group.name, request.language)
      if (request.weeb) state.setWeeb(group.jid, request.weeb === 'on')
      const lines = [], language = state.languageOf(group.jid)
      if (isNew) lines.push(hello(language))
      else if (request.language || !request.weeb) lines.push(LINES.groupOn(language))
      if (request.weeb) lines.push(request.weeb === 'on' ? LINES.weebOn : LINES.weebOff)
      return send({ text: lines.join(isNew ? '\n\n' : '\n') })
    }
    state.removeGroup(group.jid)
    cards?.turnOff(group.jid)
    return send({ text: LINES.groupOff(group.name) })
  }

  // In a private chat, the language and weeb mode are about that chat.
  if (admin === 'register' && (request.language || request.weeb) && !request.targets.length) {
    const lines = []
    if (request.language) {
      state.setLanguage(chatId, request.language)
      lines.push(LINES.languageSet[request.language])
    }
    if (request.weeb) {
      state.setWeeb(chatId, request.weeb === 'on')
      lines.push(request.weeb === 'on' ? LINES.weebOn : LINES.weebOff)
    }
    return send({ text: lines.join('\n') })
  }

  let targets = request.targets
  if (!targets.length && number) {
    // Someone on the list may have given up their number since.
    const known = `${number}@s.whatsapp.net`, found = admin === 'unregister' && state.isRegistered([known]) ? known : await findNumber(number)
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
