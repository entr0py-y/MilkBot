import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { DATA_DIR } from './config.js'

/**
 * Remembers which groups the owner registered, which of those are open to everyone, and who may use the bot.
 * A user is a list of ids, because WhatsApp uses either a phone number or a hidden id (LID) for the same person.
 */
export function createState(file = path.join(DATA_DIR, 'state.json')) {
  let data = { groups: [], openGroups: [], weebChats: [], languages: {}, couples: {}, afk: {}, recaps: {}, newYears: {}, users: [], warnings: {} }
  try {
    data = { ...data, ...JSON.parse(readFileSync(file, 'utf8')) }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  const save = () => {
    writeFileSync(`${file}.tmp`, JSON.stringify(data, null, 2), { mode: 0o600 })
    renameSync(`${file}.tmp`, file)
  }
  const without = ids => data.users.filter(user => !user.some(id => ids.includes(id)))

  return {
    groups: () => data.groups,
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
      data.openGroups = data.openGroups.filter(group => group !== jid)
      delete data.couples[jid]
      delete data.afk[jid]
      save()
    },
    /** The weekly recap of a group, as { off, last }, where `last` is the day of the last one. */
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
    /** The couple of the day, as { day, pair }. */
    coupleOf: jid => data.couples[jid],
    setCouple(jid, couple) {
      data.couples[jid] = couple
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
    /** Weeb mode is per chat, so it works in private chats too. */
    isWeeb: jid => data.weebChats.includes(jid),
    setWeeb(jid, on) {
      data.weebChats = data.weebChats.filter(chat => chat !== jid)
      if (on) data.weebChats.push(jid)
      save()
    },
    /** Adds a warning for someone in a group and returns how many they have. */
    warn(group, id) {
      const count = (data.warnings[group]?.[id] ?? 0) + 1
      data.warnings[group] = { ...data.warnings[group], [id]: count }
      save()
      return count
    },
    clearWarnings(group, id) {
      if (data.warnings[group]) delete data.warnings[group][id]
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
      data.users = [...without(ids), ids]
      save()
    },
    /** Registers several people with one write. Returns how many of them are new. */
    registerAll(people) {
      const before = data.users.length
      for (const ids of people) data.users = [...without(ids), ids]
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
