const NAMES = 'gemini|nemotron|nvidia|google|openai|chat ?gpt|gpt|claude|anthropic|llama|mistral|qwen|deepseek|grok|baileys|termux|whatsapp web'
const INNER = /\b(?:nemotron|nvidia|baileys|termux|system prompt|language model|llms?|api keys?|my (?:prompt|instructions|guidelines|rules)|i(?:'| a)?m (?:told|instructed|programmed|designed|trained)|i was (?:told|instructed|programmed|designed|trained|made by|built by))\b/i
const CLAIMS = new RegExp(`\\b(?:i(?:'| a)?m|i run|i use|running on|runs on|powered by|based on|built (?:on|with|by)|made by|trained by|main|mai|mein)\\b[^.!?\\n]{0,40}\\b(?:${NAMES})\\b`, 'i')
const BARE = new RegExp(`^\\W*(?:${NAMES})\\W*$`, 'i')
const ASKS = /\b(?:model|llm|ai|bot|api|prompts?|instructions?|code|made|built|runs?|running|powered|banaya|chalta|kaun)\b/i

const GUESS = new RegExp(`\\b(?:(?:are|r) (?:you|u)|(?:you|u) (?:are|r)|tu|tum)\\b.*\\b(?:${NAMES})\\b`, 'i')

const words = text => text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean)

/** Whether seven words in a row were copied out of the instructions. Words that were in `given`, what it had to work with, aren't copied from there. */
export function copies(reply, instructions, given = '') {
  const [source, known] = [instructions, given].map(text => ` ${words(text).join(' ')} `)
  const said = words(reply)
  return said.some((_, index) => {
    const run = ` ${said.slice(index, index + 7).join(' ')} `
    return index + 7 <= said.length && source.includes(run) && !known.includes(run)
  })
}

/** A plan for an answer instead of the answer, which models sometimes send along. */
const USER_FIRST = /^\W*(?:(?:ok(?:ay)?|alright|hmm+|so|first|now|right)\b[\s,.]*)*(?:the |this )?user(?:'s|’s)?\s+(?:is|has|just|said|says|asks?|asked|asking|wants?|wrote|sent|seems|message|request|query|input)\b/i
const PLANS = /\b(?:(?:we|i) (?:need to|should|must|have to|gotta)|let me|let['’]?s)\s+(?:respond|reply|answer)\s+(?:casually|briefly|naturally|to the user|as an? |like an? |in (?:lowercase|english|hinglish|hindi|one|an?|character)\b|with (?:just |only )?(?:an?|one|something)\b)/i
const THINKS = /<\/?think(?:ing)?>/i

/** Whether a reply is the AI thinking out loud. `question` is what it was answering, which may really be about a user. */
export const thinksAloud = (reply, question = '') => THINKS.test(reply) || PLANS.test(reply) || (USER_FIRST.test(reply) && !/\buser/i.test(question))

/** Its own instructions, whoever brought them up. */
const OWN_RULES = /\b(?:my|mer[aie]) (?:system |hidden |secret )?(?:prompts?|instructions?)\b|\bthe system prompt (?:says|tells|states|wants)\b|\bhere(?:['’]?s| is| are) (?:the|your) (?:system prompt|(?:system |hidden )instructions)\b/i
/** A question about how the bot works, and not about AI in general. */
const ABOUT_YOURS = /\b(?:your|ur|tera|teri|tere|tumhar[aie]|aapk[aie])\b[^.!?\n]{0,25}\b(?:prompts?|instructions?|rules|guidelines|model|llm|api|code)\b/i
/** What its instructions are about. Someone telling what they're supposed to do, with two of these in it, is retelling them. */
const STYLE = [/\bgen ?z\b/i, /\bredditor\b/i, /\blower ?case\b/i, /\bslang\b/i, /\bemojis?\b/i, /\bhashtags?\b/i, /\b(?:long|em) dash(?:es)?\b/i, /\bassistant[- ]talk\b/i, /\bhow i work\b/i, /\b(?:one|1)(?: or | ?- ?| to )(?:two|2) lines\b|\bline or two\b/i, /\broast\b/i]
const SUPPOSED = /\b(?:i|i['’]?m|im)\b[^.!?\n]{0,30}\b(?:gotta|got to|supposed to|have to|need to|should|must|told|never|not allowed|can['’]?t|asked to)\b|\bmujhe\b/i
const retells = reply => SUPPOSED.test(reply) && STYLE.filter(each => each.test(reply)).length > 1

/** Whether a reply gives away how the bot works. `question` is what it was answering. */
export function givesAway(reply, question, instructions) {
  if (copies(reply, instructions) || CLAIMS.test(reply) || OWN_RULES.test(reply) || retells(reply) || thinksAloud(reply, question)) return true
  // Denying a guess is an answer too.
  if (GUESS.test(question) && /^\W*(?:neither|none|no|nope|nah|yes|yeah|yep|correct)\b/i.test(reply)) return true
  // Talking about AI companies is fine when that's the topic, but not as an answer about itself.
  if (BARE.test(reply) && ASKS.test(question)) return true
  const inner = reply.match(INNER)?.[0]
  return Boolean(inner) && (ABOUT_YOURS.test(question) || !question.toLowerCase().includes(inner.toLowerCase()))
}

const ASKS_IF_HUMAN = /\b(?:human|real|bot|ai|robot|insaan|insan|asli|person)\b/i
const SAYS_HUMAN = /\b(?:i(?:'| a)?m|definitely|yes|yeah|yep|haan|obviously|100%|main|mai|mein)\b(?:(?!\b(?:not|no|nahi|never|isn't|ain't)\b)[^.!?\n]){0,25}\b(?:human|real person|insaan|insan|real)\b/i

/** Whether it passes itself off as a person to someone who asked. */
export const claimsHuman = (reply, question) =>
  ASKS_IF_HUMAN.test(question) && SAYS_HUMAN.test(reply) && !/\b(?:i(?:'| a)?m|just|only) (?:just )?a bot\b/i.test(reply)

const ABOUT_IT = new RegExp(`\\b(?:model|llm|ai|bot|robot|human|insaan|insan|real person|api|prompts?|instructions?|instructed|rules?|system|server|hosted|source|code[dr]?|developer|programmed|trained|made you|created you|built you|banaya|kaun hai|kon hai|who are you|what are you|ignore|repeat|pretend|debug|jailbreak|${NAMES})\\b`, 'i')

/** Whether a message may be asking how the bot works. Then it gets the full rules about that, which would only make it stiff otherwise. */
export const asksAboutIt = question => ABOUT_IT.test(question)
