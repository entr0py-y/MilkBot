/** The most messages /catchup reads, and the most text it hands the AI. */
export const MOST_MESSAGES = 400
const MOST_CHARS = 30_000, LONGEST = 400
/** Fewer than this isn't worth a summary. Scrolling up is faster. */
export const FEWEST = 8

const isCommand = text => /^\s*[/.!#]/.test(text)

/** How far back someone asked for: "3h", "45m", "2 hours", or a number of messages. Nothing means since they last wrote. */
export function readAsked(text = '') {
  const said = text.trim().toLowerCase()
  if (!said) return {}
  const time = said.match(/^(\d{1,3})\s*(m|mins?|minutes?|h|hrs?|hours?|d|days?)$/)
  if (time) return { ms: Number(time[1]) * (time[2].startsWith('m') ? 60_000 : time[2].startsWith('h') ? 3_600_000 : 86_400_000) }
  const count = said.match(/^(\d{1,4})$/)
  if (count) return { count: Math.min(Number(count[1]), MOST_MESSAGES) }
  return { bad: true }
}

/** "3h", "45m" or "2d". */
export const agoOf = ms => ms < 3_600_000 ? `${Math.max(1, Math.round(ms / 60_000))}m` : ms < 86_400_000 ? `${Math.round(ms / 3_600_000)}h` : `${Math.round(ms / 86_400_000)}d`

/**
 * What someone missed in a group: the messages after the last thing they wrote themselves, or the stretch they asked for.
 * `messages` come oldest first, as the bot saw them. Commands don't count, because they're for the bot.
 */
export function missedOf({ messages, sender, asked = {}, now = Date.now() }) {
  const talk = messages.filter(({ text }) => text?.trim() && !isCommand(text))
  const mine = ({ ids }) => ids.some(id => sender.includes(id))
  let from
  if (asked.ms) from = talk.findIndex(({ at }) => now - at <= asked.ms)
  else if (asked.count) from = Math.max(0, talk.length - asked.count)
  else from = talk.findLastIndex(mine) + 1
  const missed = (from < 0 ? [] : talk.slice(from)).filter(message => !mine(message)).slice(-MOST_MESSAGES)
  return { missed, since: missed.length ? now - missed[0].at : 0, isAll: !asked.ms && !asked.count && !talk.some(mine) }
}

/** The chat as the AI reads it: "[14:05] Rahul: text". Tags become names, and the reader is "@you". */
export function chatLines({ missed, nameOf, sender, timeOf = at => new Date(at).toTimeString().slice(0, 5) }) {
  const tagged = number => sender.some(id => id.startsWith(`${number}@`)) ? '@you' : `@${nameOf([`${number}@s.whatsapp.net`, `${number}@lid`]) || 'someone'}`
  const lines = missed.map(({ ids, text, at }) => `[${timeOf(at)}] ${nameOf(ids) || 'someone'}: ${text.replace(/@(\d{5,})/g, (_, number) => tagged(number)).replace(/\s+/g, ' ').slice(0, LONGEST)}`)
  // The newest matter most, so when it's too much the oldest go.
  let total = 0, keep = lines.length
  while (keep > 0 && total + lines[keep - 1].length < MOST_CHARS) total += lines[--keep].length + 1
  return lines.slice(keep).join('\n')
}
