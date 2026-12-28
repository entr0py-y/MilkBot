import path from 'node:path'
import { DATA_DIR } from './config.js'
import { findPerson, openStore } from './store.js'

const PROPOSAL_MS = 60 * 60_000
const YES = /^(?:[❤🧡💛💚💙💜🖤🤍🤎🩷💕💖💗💘💞💝💓😍🥰💍💒👍✅])/u
const NO = /^(?:[👎💔❌🚫])/u
const same = (one, other) => one.some(id => other.includes(id))

/** Two records of the same person. */
const merge = (person, other) => Object.assign(person, { ...other, ...person, name: person.name || other.name, spouse: person.spouse ?? other.spouse, owned: [...new Set([...person.owned, ...other.owned])], look: { ...other.look, ...person.look } })

/** Who is married to whom, and what everyone bought and put on for their /profile. The same in every group. */
export function createPeople({ store = openStore(path.join(DATA_DIR, 'people.json')), now = Date.now } = {}) {
  const everyone = store.data.everyone ??= []
  /** Questions nobody has answered yet, by the message that asked them. */
  const proposals = new Map()
  const find = ids => findPerson(everyone, ids, merge)
  const open = (ids, name) => {
    let person = find(ids)
    if (!person) everyone.push(person = { ids: [], name: '', owned: [], look: {} })
    person.ids = [...new Set([...person.ids, ...ids])]
    if (name) person.name = name
    return person
  }

  return {
    nameOf: ids => find(ids)?.name ?? '',
    /** What someone has put on: `cloth`, `tape` and `beads`, as far as they changed it. */
    lookOf: ids => ({ ...find(ids)?.look }),
    owns: (ids, item) => Boolean(find(ids)?.owned.includes(item)),
    /** Puts something on. With `item` it's theirs from now on. */
    wear(ids, name, look, item) {
      const person = open(ids, name)
      Object.assign(person.look, look)
      if (item && !person.owned.includes(item)) person.owned.push(item)
      store.save()
    },
    undress(ids) { const person = find(ids); if (person) { person.look = {}; store.save() } },

    /** Someone's birthday as "MM-DD", or null. */
    birthdayOf: ids => find(ids)?.birthday ?? null,
    setBirthday(ids, name, value) {
      if (!value) { const person = find(ids); if (person) { delete person.birthday; delete person.wished; store.save() } return }
      open(ids, name).birthday = value
      store.save()
    },
    wasWished: (chat, ids, year) => find(ids)?.wished?.[chat] === year,
    setWished(chat, ids, year) {
      const person = find(ids)
      if (!person) return
      person.wished = { ...person.wished, [chat]: year }
      store.save()
    },

    /** Who someone is married to, as { ids, name, since }, or null. */
    spouseOf: ids => find(ids)?.spouse ?? null,
    /** Remembers a question, until it's answered or too old. Everyone has only one open at a time. */
    propose(chat, messageId, from, to) {
      for (const [id, asked] of proposals) if (now() - asked.at > PROPOSAL_MS || same(asked.from.ids, from.ids)) proposals.delete(id)
      proposals.set(messageId, { chat, from, to, at: now() })
    },
    /** What a reaction to a message means for it: true, false, or null when it's neither yes nor no. */
    readReaction: emoji => YES.test(emoji) ? true : NO.test(emoji) ? false : null,
    /** The person who was asked answers, by reacting to the question, or in words to the last one. Returns { result, from, to }, or null when there was none. */
    answer(chat, ids, isYes, messageId, name = '') {
      const [id, asked] = [...proposals].filter(([id, each]) => each.chat === chat && now() - each.at <= PROPOSAL_MS && same(each.to.ids, ids) && (!messageId || id === messageId)).at(-1) ?? []
      if (!asked || isYes === null) return null
      proposals.delete(id)
      // Someone who never wrote in the group has no name yet, until they answer.
      const { from } = asked, to = { ...asked.to, name: name || asked.to.name }
      if (!isYes) return { result: 'no', from, to }
      const [one, other] = [open(from.ids, from.name), open(to.ids, to.name)]
      if (one.spouse || other.spouse) return { result: 'gone', from, to }
      one.spouse = { ids: other.ids, name: to.name, since: now() }
      other.spouse = { ids: one.ids, name: from.name, since: now() }
      store.save()
      return { result: 'married', from, to }
    },
    /** Ends a marriage for both of them. */
    divorce(ids) {
      const person = find(ids), other = person?.spouse && find(person.spouse.ids)
      if (!person?.spouse) return
      delete person.spouse
      if (other) delete other.spouse
      store.save()
    }
  }
}
