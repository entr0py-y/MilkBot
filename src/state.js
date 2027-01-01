import path from 'node:path'
import { DATA_DIR } from './config.js'
import { readSafely, writeSafely } from './store.js'

/**
 * Remembers which groups the owner registered, which of those are open to everyone, and who may use the bot.
 * A user is a list of ids, because WhatsApp uses either a phone number or a hidden id (LID) for the same person.
 */
export function createState(file = path.join(DATA_DIR, 'state.json')) {
  const data = { groups: [], openGroups: [], weebChats: [], aiOffChats: [], welcomes: {}, codes: {}, languages: {}, afk: {}, recaps: {}, newYears: {}, users: [], warnings: {}, ...readSafely(file) }
  const save = () => writeSafely(file, JSON.stringify(data, null, 2))
  /** Someone's ids with the ones that were saved before. A group's list doesn't always have the phone number. */
  const known = ids => [...new Set([...ids, ...data.users.filter(user => user.some(id => ids.includes(id))).flat()])]
  const without = ids => data.users.filter(user => !user.some(id => ids.includes(id)))

  return {
    groups: () => data.groups,
    /** Every group with a short number that stays the same, also when it's registered again later. */
    coded() {
      const fresh = data.groups.filter(({ jid }) => !data.codes[jid])
      for (const { jid } of fresh) data.codes[jid] = Math.max(0, ...Object.values(data.codes)) + 1
      if (fresh.length) save()
      return data.groups.map(group => ({ ...group, code: data.codes[group.jid] })).sort((a, b) => a.code - b.code)
    },
    /** Groups get new names, and the list should show the one they have now. */
    renameGroup(jid, name) {
      const group = data.groups.find(group => group.jid === jid)
      if (group && name && group.name !== name) { group.name = name; save() }
    },
    isGroupOn: jid => data.groups.some(group => group.jid === jid),
    /** The language replies use in a chat. English unless someone changed it. */
    languageOf: jid => data.groups.find(group => group.jid === jid)?.language ?? data.languages[jid] ?? 'english',
    setLanguage(jid, language) {
      const group = data.groups.find(group => group.jid === jid)
      if (group) group.language = language
      else data.languages[jid] = language
      save()
    },
    /** Registering again keeps the language unless a new one is given. */
    addGroup(jid, name, language = this.languageOf(jid)) {
      data.groups = [...data.groups.filter(group => group.jid !== jid), { jid, name, language }]
      save()
    },
    /** Also closes the group, so registering it again starts with the guest list only. */
    removeGroup(jid) {
      data.groups = data.groups.filter(group => group.jid !== jid)
      data.weebChats = data.weebChats.filter(chat => chat !== jid)
      data.aiOffChats = data.aiOffChats.filter(chat => chat !== jid)
      data.openGroups = data.openGroups.filter(group => group !== jid)
      delete data.welcomes[jid]
      delete data.afk[jid]
      save()
    },
    /** { off } for a group that gets no New Year greetings. For 'owner', { last } is the day the weekly backup went out. */
    recapOf: jid => data.recaps[jid] ?? {},
    setRecap(jid, change) {
      data.recaps[jid] = { ...data.recaps[jid], ...change }
      save()
    },
    /** Which New Year messages a group already had, like "2027 midnight". */
    hadNewYear: (jid, what) => Boolean(data.newYears[jid]?.includes(what)),
    setNewYear(jid, what) {
      data.newYears[jid] = [...data.newYears[jid] ?? [], what].slice(-6)
      save()
    },
    /** Who is away in a group, as { ids, name, reason, since }. */
    afkIn: jid => data.afk[jid] ?? [],
    setAfk(jid, person) {
      data.afk[jid] = [...this.afkIn(jid).filter(({ ids }) => !ids.some(id => person.ids.includes(id))), person]
      save()
    },
    clearAfk(jid, person) {
      data.afk[jid] = this.afkIn(jid).filter(({ ids }) => !ids.some(id => person.includes(id)))
      save()
    },
    /** Switched off with /switchoff. Saved, so an update or a restart doesn't switch the bot back on. */
    isOff: () => Boolean(data.off),
    setOff(on) {
      data.off = on
      save()
    },
    /** Weeb mode is per chat, so it works in private chats too. */
    isWeeb: jid => data.weebChats.includes(jid),
    setWeeb(jid, on) {
      data.weebChats = data.weebChats.filter(chat => chat !== jid)
      if (on) data.weebChats.push(jid)
      save()
    },
    /** Welcome message config for a group, as { on, text }. */
    welcomeOf: jid => data.welcomes[jid] ?? { on: false, text: '' },
    setWelcome(jid, change) {
      data.welcomes[jid] = { ...this.welcomeOf(jid), ...change }
      save()
    },
    /** Freeform AI chat is on unless turned off for this chat. Commands and games keep working either way. */
    isAiOn: jid => !data.aiOffChats.includes(jid),
    setAi(jid, on) {
      data.aiOffChats = data.aiOffChats.filter(chat => chat !== jid)
      if (!on) data.aiOffChats.push(jid)
      save()
    },
    /** Adds a warning for someone in a group and returns how many they have. */
    warn(group, ids) {
      const had = data.warnings[group] ?? {}, count = Math.max(0, ...[ids].flat().map(id => had[id] ?? 0)) + 1
      data.warnings[group] = { ...had, ...Object.fromEntries([ids].flat().map(id => [id, count])) }
      save()
      return count
    },
    clearWarnings(group, ids) {
      for (const id of [ids].flat()) if (data.warnings[group]) delete data.warnings[group][id]
      save()
    },
    isOpen: jid => data.openGroups.includes(jid),
    setOpen(jid, open) {
      data.openGroups = data.openGroups.filter(group => group !== jid)
      if (open) data.openGroups.push(jid)
      save()
    },
    users: () => data.users,
    isRegistered: ids => data.users.some(user => user.some(id => ids.includes(id))),
    register(ids) {
      data.users = [...without(ids), known(ids)]
      save()
    },
    /** Registers several people with one write. Returns how many of them are new. */
    registerAll(people) {
      const before = data.users.length
      for (const ids of people) data.users = [...without(ids), known(ids)]
      save()
      return data.users.length - before
    },
    /** Returns how many of these people were registered. */
    unregisterAll(people) {
      const before = data.users.length
      data.users = without(people.flat())
      save()
      return before - data.users.length
    },
    /** Returns whether the person was registered. */
    unregister(ids) {
      const before = data.users.length
      data.users = without(ids)
      save()
      return data.users.length < before
    }
  }
}
