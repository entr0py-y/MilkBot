import { LINES } from './voice.js'

const LANGUAGES = ['english', 'hinglish']
/** What can be switched, by every name people may type for it. */
const NAMES = { language: 'language', lang: 'language', ai: 'ai', weeb: 'weeb', weebmode: 'weeb', card: 'cards', cards: 'cards', everyone: 'everyone', all: 'everyone', welcome: 'welcome', newyear: 'newyear' }

/** Reads "ai off weebmode=on hinglish" into [{ name, value }], or null when something in it makes no sense. */
export function readSettings(text) {
  const found = []
  let rest = text.trim()
  while (rest) {
    const [whole, language, typed, value] = /^(?:(english|hinglish)|([a-z]+(?:\s+mode)?)\s*[=:\s]\s*(on|off|english|hinglish))(?=[\s,]|$)[\s,]*/i.exec(rest) ?? []
    if (!whole) return null
    const name = language ? 'language' : NAMES[typed.toLowerCase().replace(/\s+/g, '')], wanted = (language ?? value).toLowerCase()
    if (!name || (name === 'language' ? !LANGUAGES.includes(wanted) : LANGUAGES.includes(wanted))) return null
    found.push({ name, value: wanted })
    rest = rest.slice(whole.length)
  }
  return found.length ? found : null
}

/** How a group is set up. */
export const modesOf = ({ state, cards }, jid) => ({
  language: state.languageOf(jid), ai: state.isAiOn(jid), weeb: state.isWeeb(jid), cards: Boolean(cards?.isOn(jid)),
  everyone: state.isOpen(jid), welcome: Boolean(state.welcomeOf(jid).on), newyear: !state.recapOf(jid).off
})

/** Changes one of them, to 'on', 'off' or a language. Returns false when there is no such thing. */
export function changeMode({ state, cards, forgetTalk }, jid, name, value) {
  if (!(name === 'language' ? LANGUAGES : Object.values(NAMES).includes(name) ? ['on', 'off'] : []).includes(value)) return false
  const on = value === 'on'
  if (name === 'language') {
    if (state.languageOf(jid) !== value) forgetTalk?.(jid)
    state.setLanguage(jid, value)
  } else if (name === 'ai') state.setAi(jid, on)
  else if (name === 'weeb') state.setWeeb(jid, on)
  else if (name === 'cards') on ? cards?.turnOn(jid) : cards?.turnOff(jid)
  else if (name === 'everyone') state.setOpen(jid, on)
  else if (name === 'welcome') state.setWelcome(jid, { on })
  else state.setRecap(jid, { off: !on })
  return true
}

/**
 * /groups for the owner, in private: which groups the bot is on in, how each one is set up, and changing that from there.
 * Every group has a code like g1. Nothing of this is said in the group itself.
 */
export async function runGroups({ args, raw = '', state, cards, activity, chat, say }) {
  const groups = state.coded()
  const wanted = args.trim()
  if (!groups.length) return say(LINES.groupsNone)
  if (!wanted || /^(?:list|all)$/i.test(wanted)) return say(LINES.groupList(groups.map(group => ({ ...group, ...modesOf({ state, cards }, group.jid) }))))

  const [whole, code] = /^g?\s*#?(\d{1,4})(?=[\s:,]|$)[\s:,]*/i.exec(wanted) ?? []
  const group = groups.find(group => group.code === Number(code))
  if (!group) return say(whole ? LINES.groupUnknown(code) : LINES.groupHow(groups[0].code))
  // The same words as with /welcome in the group itself.
  const { jid, name } = group, rest = wanted.slice(whole.length).trim().replace(/^welcome\s*[=:]?\s*(?:(on|enable|yes|start)|off|disable|no|stop)$/i, (_, on) => `welcome ${on ? 'on' : 'off'}`)

  if (!rest || /^(?:info|status|settings)$/i.test(rest)) {
    // It may have been thrown out, or have no internet. What it knows itself is still worth showing.
    const look = await chat.lookAt(jid).catch(() => null)
    if (look) state.renameGroup(jid, look.name)
    return say(LINES.groupInfo({
      ...modesOf({ state, cards }, jid), code, name: look?.name || name, game: look?.game,
      people: look && look.people.length + 1, isAdmin: look?.botIsAdmin,
      messages: look && activity.ranking(jid, look.people).reduce((sum, { count }) => sum + count, 0)
    }))
  }

  if (/^(?:unregister|leave|remove)$/i.test(rest)) {
    if (!/^unregister$/i.test(rest)) return say(LINES.groupLeave(code))
    state.removeGroup(jid)
    cards?.turnOff(jid)
    chat.leaveBehind(jid)
    return say(LINES.groupOff(name))
  }

  const text = /^welcome\s+(?![=:]?\s*(?:on|off)\b|status$)(.+)$/is.exec(rest)?.[1]
  if (text) {
    // As it was typed, because a welcome may have several lines.
    const written = /\bwelcome\s+([\s\S]+)$/i.exec(raw)?.[1].trim() || text
    state.setWelcome(jid, { on: true, text: written.slice(0, 400) })
    return say(LINES.groupChanged({ code, name, changes: [['welcome', 'on']] }))
  }

  const settings = readSettings(rest)
  if (!settings) return say(LINES.groupHow(code))
  for (const { name, value } of settings) changeMode({ state, cards, forgetTalk: chat.forgetTalk }, jid, name, value)
  return say(LINES.groupChanged({ code, name, changes: settings.map(({ name, value }) => [name, value]) }))
}
