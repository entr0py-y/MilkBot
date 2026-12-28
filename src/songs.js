import { searchMusic, searchVideos } from './youtube.js'

const LISTED = 6
/** In seconds. Shorter ones are snippets, longer ones are mixes. */
const [SHORTEST, LONGEST] = [40, 900]
/** Several songs can have the same name. One that's played this many times as often is the one people mean. */
const FAMOUS = 1.5
/** A song YouTube doesn't show for these words isn't the one people mean when something else there has this many times the views. */
const DWARFED = 5
/** A song this many people play needs less proof. */
const KNOWN = 50_000_000

/** The words in a text, so that "K.K." is "kk", "We're" is "were" and "Beyoncé" is "beyonce". */
export const wordsOf = text => text.normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f'’‘`´]/g, '')
  .replace(/(?<![\p{L}\p{N}])(?:\p{L}\.\s?){2,}/gu, initials => `${initials.replace(/[.\s]/g, '')} `).match(/[\p{L}\p{M}\p{N}]+/gu) ?? []

/** What stands next to a name: "(Live)", "[Remix]" and " - Acoustic". */
const ASIDE = /\(.*?\)|\[.*?\]|\s[-–|]\s.*$/g
/** "Kesariya (From "Brahmastra")" is just "Kesariya". */
export const shortTitle = title => { const name = title.replace(ASIDE, ' ').replace(/[()[\]]/g, ' ').replace(/\s+/g, ' ').trim(); return wordsOf(name).length ? name : title }
const core = title => wordsOf(shortTitle(title))
export { core as coreOf }

/** Versions nobody means unless they say so. The second kind only counts next to the name, because "Piano Man" and "Cover Me Up" are songs. */
const VERSION = /remix|slowed|reverb|sped ?up|speed ?up|nightcore|karaoke|lo-?fi\b|mash-?up|\b8d\b|\b8-?bit\b|bass ?boost|hoodtrap|ringtone|\bamv\b|\btribute\b|originally performed|\bcover (?:by|song|version)\b|\b(?:piano|guitar|violin|flute|drum|acoustic|female|male|live) (?:cover|version|performance)\b/gi
const NEXT_TO_NAME = /\bcover\b|\bpiano\b|\bacoustic\b|\binstrumental\b|\borchestral\b|\blive\b|\breprise\b|\bunplugged\b|\bmix\b|\bflip\b|\bfemale\b|\bstripped\b|\bdemo\b/gi
const found = (text, pattern) => (text.match(pattern) ?? []).map(word => word.toLowerCase().replace(/[^a-z0-9]/g, '').replace('speed', 'sped'))
const versionsOf = title => [...found(title, VERSION), ...found((title.match(ASIDE) ?? []).join(' '), NEXT_TO_NAME)]
const mentions = (text, versions) => [...found(text, VERSION), ...found(text, NEXT_TO_NAME)].some(word => versions.some(version => word.includes(version) || version.includes(word)))
/** Whether a title is some other version, and not one that was asked for. */
export const isVariant = (title, asked) => { const versions = versionsOf(title); return versions.length > 0 && !mentions(asked, versions) }
/** Whether a title could be what was asked for. When that's a version, like "slowed", the original isn't. */
const fits = (title, asked, versions = found(asked, VERSION)) => !isVariant(title, asked) && (!versions.length || mentions(title, versions))
export { fits as fitsAsked }
/** Videos about a song or a film that aren't the song. */
const NOT_A_SONG = /\b(?:trailer|teaser|promo|full movie|movie clip|movie scene|interview|reaction|reacts?|behind the scenes|making of|tutorial|lesson|how to|dance practice|podcast|review|explained|news|shorts?)\b/i

/** Words that say nothing about which song it is. */
const FILLER = new Set('a an the of by to in is it my and that this goes song songs music full lyrics lyric video audio official please play new latest from with gana gaana wala'.split(' '))
/** How many of the words someone typed are in a text, from 0 to 1. */
function share(query, text) {
  const all = wordsOf(query), telling = all.filter(word => !FILLER.has(word)), words = telling.length ? telling : all, there = new Set(wordsOf(text))
  return words.length ? words.filter(word => there.has(word)).length / words.length : 0
}

/** Parts of names that lots of artists have. */
const COMMON = new Set('the and feat with dj mc lil young big los las official music songs song band orchestra records singers kids cast love'.split(' '))
/** Whether one of the artists is named among some words. YouTube cuts long lists short, often after the first name, so that's enough. */
export const credits = (artist, there) => artist.split(/,|&|\+|\bfeat\b|\bft\b|\sx\s/i).some(name => {
  const words = wordsOf(name), first = words.find(word => word.length > 2 && !COMMON.has(word) && !found(word, VERSION).length)
  return words.length > 0 && (words.every(word => there.has(word)) || there.has(first))
})
/** What's left of some words without the ones in a name, each taken out once. A cover by "Love Songs" isn't by the one who sings "Love Me". */
function without(words, name) {
  const left = [...words]
  for (const word of name) if (left.includes(word)) left.splice(left.indexOf(word), 1)
  return new Set(left)
}

/** Whether the words next to a song's name say that it's this one: one of the artists, or the film it's from. */
const isFrom = ({ artist, album }, name, there) => {
  const film = core(album.replace(/\b(?:original|motion|picture|soundtrack|single|ep|deluxe|edition|vol|the best of|hits)\b/gi, ' '))
  return credits(artist, there) || (film.length > 0 && film.join(' ') !== name.join(' ') && film.every(word => there.has(word)))
}
/** Whether a video is about this song. */
const isAbout = (video, song) => {
  const words = wordsOf(`${video.title} ${video.by}`), name = core(song.title)
  return name.every(word => words.includes(word)) && isFrom(song, name, without(words, name))
}

/** The video someone most likely means: high up, well known, and preferably from the artist or the label. `asked` is how much of what they typed it has to say. */
export function bestVideo(videos, query, asked = 0) {
  // Ten times the views count as much as being two places higher.
  const score = video => video.trust + (/\bofficial\b/i.test(video.title) ? 1 : 0) + Math.log10(video.views + 1) - videos.indexOf(video) * 0.5
  return videos.filter(({ title, by, seconds }) => seconds >= SHORTEST && seconds <= LONGEST && fits(title, query) && (!NOT_A_SONG.test(title) || NOT_A_SONG.test(query)) && share(query, `${title} ${by}`) >= asked)
    .sort((a, b) => score(b) - score(a))[0] ?? null
}

/**
 * Which song someone means, or null. YouTube Music only has real songs, and finds them by a line of the lyrics too. But it always answers
 * something, and doesn't have every song in every country, so what it says has to fit the words, or what YouTube itself finds for them.
 */
export function identify(query, music, videos) {
  const songs = (music ?? []).filter(({ title, seconds }) => seconds >= SHORTEST && seconds <= LONGEST && fits(title, query)).slice(0, 5)
  const rival = bestVideo(videos ?? [], query, music ? 0.6 : 0)
  const isMeant = song => {
    if (!videos || videos.some(video => isAbout(video, song))) return true
    const said = share(query, `${song.title} ${song.artist} ${song.album}`)
    if (said >= 0.6 && !(rival?.views > song.plays * DWARFED)) return true
    // A line of the lyrics often has only one of the words in it, and words in another script can't be compared at all.
    return !rival && song === songs[0] && song.plays >= KNOWN && (said > 0 || !/[a-z0-9]/i.test(query))
  }
  let song = songs.find(isMeant)
  if (!song) return rival && { ...rival, name: rival.title }
  const name = core(song.title)
  // Only the name was typed, so it's about the most famous one with that name.
  if (wordsOf(query).every(word => name.includes(word) || FILLER.has(word))) {
    const heard = song => song.plays + (videos ?? []).reduce((sum, video) => sum + (isAbout(video, song) ? video.views : 0), 0)
    const [famous] = songs.filter(({ title }) => core(title).join(' ') === name.join(' ')).sort((a, b) => heard(b) - heard(a))
    if (heard(famous) >= heard(song) * FAMOUS) song = famous
  }
  return { ...song, by: song.artist, name: `${shortTitle(song.title)} by ${song.artist}` }
}

/** The one song someone means, or null. It only searches; nothing is downloaded. */
export async function findOne(query, { music = searchMusic, videos = searchVideos } = {}) {
  if (!wordsOf(query).length) return null
  const [songs, watched] = await Promise.allSettled([music(query), videos(query)])
  for (const { reason } of [songs, watched]) if (reason) console.error('Song search:', reason.message)
  return identify(query, songs.value, watched.value)
}

/** The preview that belongs to a song, or null. It has to have the same name and be by one of the same artists, or from the same film. */
export function clipOf(clips, song, query) {
  const all = wordsOf(`${song.title} ${song.by} ${song.album ?? ''}`)
  const isSame = clip => {
    const name = core(clip.track)
    // A song from YouTube Music has its name on its own. A video only has a title with everything in it.
    if (song.artist) return core(song.title).join(' ') === name.join(' ') && isFrom(clip, name, new Set(wordsOf(`${song.artist} ${song.album}`)))
    return name.every(word => all.includes(word)) && isFrom(clip, name, without(all, name))
  }
  const extra = ({ track }) => wordsOf(track).filter(word => !all.includes(word)).length
  const off = ({ seconds }) => Math.abs(seconds - song.seconds)
  return clips.filter(clip => isSame(clip) && fits(clip.track, `${song.title} ${query}`, versionsOf(song.title))).sort((a, b) => extra(a) - extra(b) || off(a) - off(b))[0] ?? null
}

/**
 * Songs, the right one first, with { isRight, video } for the whole song. `apple(words)` finds 30 second previews.
 * When the right song has no preview there is only { kind: 'video' }, because the preview of some other song is worse than none.
 */
export async function findSongs(query, { apple, music = searchMusic, videos = searchVideos }) {
  if (!wordsOf(query).length) return []
  const [songs, watched] = await Promise.allSettled([music(query), videos(query)])
  for (const { reason } of [songs, watched]) if (reason) console.error('Song search:', reason.message)
  // Without YouTube it's up to Apple, like it always was.
  if (songs.reason && watched.reason) return apple(query)
  const song = identify(query, songs.value, watched.value)
  if (!song) return (await apple(query)).filter(({ title, track }) => share(query, title) >= 0.6 && fits(track, query))

  const words = song.artist ? `${core(song.title).join(' ')} ${song.artist.split(/,|&/)[0]}` : query
  const others = [], ask = async text => { others.push(...await apple(text).catch(error => { console.error('Song previews:', error.message); return [] })); return clipOf(others, song, query) }
  const clip = await ask(words) ?? (words === query ? null : await ask(query))
  if (!clip) return [{ kind: 'video', title: song.name, video: song }]
  return [{ ...clip, isRight: true, video: song }, ...others.filter(other => other !== clip)].slice(0, LISTED)
}
