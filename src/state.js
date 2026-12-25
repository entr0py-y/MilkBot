import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { DATA_DIR } from './config.js'

/**
 * Remembers which groups are open to everyone and who the owner registered.
 * A user is a list of ids, because WhatsApp uses either a phone number or a hidden id (LID) for the same person.
 */
export function createState(file = path.join(DATA_DIR, 'state.json')) {
  let data = { openGroups: [], users: [] }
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
    /** Returns whether the person was registered. */
    unregister(ids) {
      const before = data.users.length
      data.users = without(ids)
      save()
      return data.users.length < before
    }
  }
}
