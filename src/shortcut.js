// Words that add nothing to "make it a sticker", in English, Hindi and Hinglish.
const FILLER = new Set(`a an the it this that these one me my for us please pls plz bro bhai yaar yar dude oye hey now also and aur just only
  can could you u to into in as of from here fast quick quickly na ji to too again ab jaldi
  isko isse iska iski ise isee is iss ye yeh usko uska mujhe mereko mere liye ko ka ki ek ek
  photo pic picture image img gif video clip reel wala wali vala`.split(/\s+/))
const VERBS = new Set('make create convert turn change do send give bana banao banado bnao bna bnado bnade bnake bnana banade banake bnake de do dedo dede dena kar karo kardo karde kr krdo krde bhej bhejo'.split(' '))
const STICKER = /^(?:sticker|stickers|stiker|stikar|stcker)$/

const words = text => text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean)

/** Understands plain sticker requests without AI: { caption }, or null when it takes real understanding. */
export function readStickerRequest(prompt) {
  // "write MONDAY on it", alone or after "make it a sticker and". Anything about sound needs the AI.
  const write = prompt.match(/^(.*?)\bwrite\s+["“'‘]?(.+?)["”'’]?(?:\s+(?:on|in|over)\s+(?:it|this|that|the sticker))?\s*[.!]*$/is)
  const [before, caption] = write ? [write[1], write[2].trim()] : [prompt, '']
  if (/\b(?:sound|song|audio|music|voice|gaana|gana|add|with|sticker|saying)\b/i.test(caption)) return null

  const all = words(before)
  if (!all.every(word => STICKER.test(word) || VERBS.has(word) || FILLER.has(word))) return null
  const named = all.some(word => STICKER.test(word))
  if (!named && !caption) return null
  // `command` is false for a lone "sticker", which in a group could be said to anyone.
  return { caption, command: Boolean(caption) || all.some(word => VERBS.has(word)) }
}
