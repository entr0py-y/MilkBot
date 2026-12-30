const LANGUAGES = `english hindi hinglish urdu punjabi bengali marathi gujarati tamil telugu kannada malayalam odia assamese sanskrit nepali bhojpuri haryanvi
spanish french german italian portuguese dutch russian ukrainian polish turkish arabic persian hebrew greek swedish norwegian danish finnish czech romanian hungarian
japanese korean chinese mandarin cantonese thai vietnamese indonesian malay filipino swahili latin`.split(/\s+/)
const NAMES = new Map([...LANGUAGES.map(name => [name, name]), ['bangla', 'bengali'], ['farsi', 'persian'], ['tagalog', 'filipino'], ['angrezi', 'english'], ['oriya', 'odia'], ['eng', 'english']])

/**
 * Reads what comes behind /translate into { to, text }. `to` is empty when nobody named a language.
 * "spanish", "to spanish how are you" and "how are you in spanish" all work.
 */
export function readTranslation(args = '') {
  const said = args.trim()
  const [, first = '', rest = ''] = /^(?:(?:to|into|in)\s+)?(\p{L}+)[:,]?(?:\s+(.*))?$/isu.exec(said) ?? []
  if (NAMES.has(first.toLowerCase())) return { to: NAMES.get(first.toLowerCase()), text: rest.trim() }
  const [, text = '', last = ''] = /^(.*\S)\s+(?:to|into|in)\s+(\p{L}+)[.?!]*$/isu.exec(said) ?? []
  if (NAMES.has(last.toLowerCase())) return { to: NAMES.get(last.toLowerCase()), text: text.trim() }
  return { to: '', text: said }
}
