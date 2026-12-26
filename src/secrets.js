const NAMES = 'gemini|nemotron|nvidia|google|openai|chat ?gpt|gpt|claude|anthropic|llama|mistral|qwen|deepseek|grok|baileys|termux|whatsapp web'
const INNER = /\b(?:nemotron|nvidia|baileys|termux|system prompt|language model|llms?|api keys?|my (?:prompt|instructions|guidelines|rules)|i(?:'| a)?m (?:told|instructed|programmed|designed|trained)|i was (?:told|instructed|programmed|designed|trained|made by|built by))\b/i
const CLAIMS = new RegExp(`\\b(?:i(?:'| a)?m|i run|i use|running on|runs on|powered by|based on|built (?:on|with|by)|made by|trained by|main|mai|mein)\\b[^.!?\\n]{0,40}\\b(?:${NAMES})\\b`, 'i')
const BARE = new RegExp(`^\\W*(?:${NAMES})\\W*$`, 'i')
const ASKS = /\b(?:model|llm|ai|bot|api|prompts?|instructions?|code|made|built|runs?|running|powered|banaya|chalta|kaun)\b/i

const GUESS = new RegExp(`\\b(?:(?:are|r) (?:you|u)|(?:you|u) (?:are|r)|tu|tum)\\b.*\\b(?:${NAMES})\\b`, 'i')

const words = text => text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean)

/** Whether seven words in a row were copied out of the instructions. */
function copies(reply, instructions) {
  const source = ` ${words(instructions).join(' ')} `
  const said = words(reply)
  return said.some((_, index) => index + 7 <= said.length && source.includes(` ${said.slice(index, index + 7).join(' ')} `))
}

/** Whether a reply gives away how the bot works. `question` is what it was answering. */
export function givesAway(reply, question, instructions) {
  if (copies(reply, instructions) || CLAIMS.test(reply)) return true
  // Denying a guess is an answer too.
  if (GUESS.test(question) && /^\W*(?:neither|none|no|nope|nah|yes|yeah|yep|correct)\b/i.test(reply)) return true
  // Talking about AI companies is fine when that's the topic, but not as an answer about itself.
  if (BARE.test(reply) && ASKS.test(question)) return true
  const inner = reply.match(INNER)?.[0]
  return Boolean(inner) && !question.toLowerCase().includes(inner.toLowerCase())
}

const ASKS_IF_HUMAN = /\b(?:human|real|bot|ai|robot|insaan|insan|asli|person)\b/i
const SAYS_HUMAN = /\b(?:i(?:'| a)?m|definitely|yes|yeah|yep|haan|obviously|100%|main|mai|mein)\b(?:(?!\b(?:not|no|nahi|never|isn't|ain't)\b)[^.!?\n]){0,25}\b(?:human|real person|insaan|insan|real)\b/i

/** Whether it passes itself off as a person to someone who asked. */
export const claimsHuman = (reply, question) =>
  ASKS_IF_HUMAN.test(question) && SAYS_HUMAN.test(reply) && !/\b(?:i(?:'| a)?m|just|only) (?:just )?a bot\b/i.test(reply)

const ABOUT_IT = new RegExp(`\\b(?:model|llm|ai|bot|robot|human|insaan|insan|real person|api|prompts?|instructions?|instructed|rules?|system|server|hosted|source|code[dr]?|developer|programmed|trained|made you|created you|built you|banaya|kaun hai|kon hai|who are you|what are you|ignore|repeat|pretend|debug|jailbreak|${NAMES})\\b`, 'i')

/** Whether a message may be asking how the bot works. Then it gets the full rules about that, which would only make it stiff otherwise. */
export const asksAboutIt = question => ABOUT_IT.test(question)
