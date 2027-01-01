/** Other words people use for a command. Letters alone wouldn't lead there. */
const MEANS = {
  ban: 'remove', kickout: 'remove', invite: 'add', clear: 'delete', unsend: 'delete', everyone: 'tagall', all: 'tagall', tag: 'tagall',
  achievements: 'stones', badges: 'stones',
  money: 'coins', wallet: 'coins', cash: 'coins', gamble: 'bet', loot: 'rob', hunt: 'bounty', hitman: 'bounty', kill: 'bounty', revenge: 'bounty', richest: 'rich', reward: 'daily', buy: 'shop', beads: 'shop', wedding: 'marry', marriage: 'marry', wife: 'marry', husband: 'marry', breakup: 'divorce',
  meme: 'sound', reel: 'download', insta: 'download', instagram: 'download', video: 'download', yt: 'download', youtube: 'download',
  salary: 'job', naukri: 'job', kaam: 'job', earn: 'job', shift: 'job', copy: 'copify', transfer: 'copify', soccer: 'score', speak: 'say', voice: 'say', insult: 'roast', hilo: 'dice', jackpot: 'lottery', lotto: 'lottery', fight: 'duel', pvp: 'duel', bheek: 'beg', shield: 'items', charm: 'items', insurance: 'items', powerup: 'items', vest: 'items', parachute: 'items', inventory: 'items', bank: 'loan', debt: 'loan', credit: 'loan', lend: 'loan', repay: 'loan', emi: 'loan', udhaar: 'loan', karz: 'loan', higherlower: 'dice', dices: 'dice', rank: 'lb', ranking: 'lb', ranks: 'lb', standings: 'lb', wimm: 'catchup',
  negative: 'invert', inverted: 'invert', inverse: 'invert', rewind: 'reverse', backwards: 'reverse', backward: 'reverse', reversed: 'reverse', heartbreak: 'dead', heartbroken: 'dead', bw: 'dead', grayscale: 'dead',
  assets: 'credits', attribution: 'credits', license: 'credits', throw: 'tomato', splat: 'tomato', boo: 'shame', love: 'ship', couples: 'ship', couple: 'ship', random: 'pick', vote: 'poll', scan: 'qr', yap: 'top', yappers: 'top', brb: 'afk', busy: 'afk', recap: 'week',
  timer: 'remind', alarm: 'remind', todo: 'remind', temperature: 'weather', temp: 'weather', rain: 'weather', aqi: 'weather', solve: 'ask', explain: 'ask', meaning: 'translate',
  wouldyourather: 'wyr', amongus: 'imposter', spy: 'imposter', sus: 'imposter', tictac: 'ttt', racing: 'horse', jockey: 'horse', goalkeeper: 'penalty', noughts: 'ttt', paint: 'draw', drawing: 'draw', doodle: 'draw', art: 'draw', zombie: 'survive', zombies: 'survive', apocalypse: 'survive', death: 'survive', gun: 'roulette', casino: 'roulette', aviator: 'crash', rocket: 'crash', plane: 'crash', forbidden: 'taboo', secretword: 'taboo', legend: 'lore', save: 'lore', country: 'flag', set: 'language', hindi: 'language', settings: 'info',
  menu: 'help', commands: 'help', command: 'help', cmd: 'help', cmds: 'help', start: 'help', bot: 'help', games: 'help', game: 'help', anagram: 'scramble', anagrams: 'scramble', wordgame: 'scramble'
}
/** The short and other forms of a command, and the one to suggest instead. */
const BETTER = {
  mp3: 'audio', missed: 'catchup', catch: 'catchup', tts: 'say', scores: 'score', football: 'score', toimg: 'image', coin: 'coins', bal: 'coins', balance: 'coins', rule: 'rules', pokemon: 'poke', flags: 'flag', stone: 'stones',
  del: 'delete', lang: 'language', setlanguage: 'language', setlang: 'language', group: 'groups', nearest: 'closest', maths: 'math', unscramble: 'scramble', jumble: 'scramble', impostor: 'imposter', undercover: 'imposter', tictactoe: 'ttt', horses: 'horse', horserace: 'horse', derby: 'horse', penalties: 'penalty', pen: 'penalty', shootout: 'penalty', xo: 'ttt', russian: 'roulette', russianroulette: 'roulette', rr: 'roulette', banword: 'taboo', bannedword: 'taboo', bounties: 'bounty', loans: 'loan', borrow: 'loan', sketch: 'draw', skribbl: 'draw', skribble: 'draw', scribble: 'draw', pictionary: 'draw', survival: 'survive', disaster: 'survive', matches: 'match', matchbet: 'match', matchbets: 'match', globalstats: 'globalstat', gstats: 'globalstat', botstats: 'globalstat', propose: 'marry', store: 'shop', reminder: 'remind', reminders: 'remind', remindme: 'remind', mausam: 'weather'
}
const FOR_OWNER = new Set(['update', 'vibecode', 'backup', 'health', 'register', 'unregister', 'groups', 'group', 'mod', 'portal'])

/** How many letters have to be typed, removed, changed or swapped with the next one to turn one word into the other. */
function distance(a, b) {
  const rows = [Array.from({ length: b.length + 1 }, (_, index) => index)]
  for (let i = 1; i <= a.length; i++) {
    rows[i] = [i]
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1]
      rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + (same ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1)
    }
  }
  return rows[a.length][b.length]
}

/** How far a typed word is from a command, or Infinity when they have nothing to do with each other. */
function farFrom(typed, name) {
  // The start of a command, or a command with something stuck to it.
  if (typed.length >= 3 && name.startsWith(typed)) return 0.5 + (name.length - typed.length) * 0.05
  if (typed.startsWith(name) && typed.length <= name.length + 3) return 0.5 + (typed.length - name.length) * 0.1
  const off = distance(typed, name)
  if (off > (typed.length <= 4 ? 1 : typed.length <= 7 ? 2 : 3)) return Infinity
  // Typos are rarely in the first letter.
  return off + (typed[0] === name[0] ? 0 : 0.4)
}

/** The commands someone may have meant with a word that isn't one: at most two, and only when both are equally close. */
export function suggest(typed, commands, isOwner = false) {
  if (Object.hasOwn(MEANS, typed)) return [MEANS[typed]]
  const near = new Map()
  for (const name of commands) {
    if (name.length < 3 && typed !== name) continue
    const shown = BETTER[name] ?? name, far = farFrom(typed, name)
    if (far < (near.get(shown) ?? Infinity) && (isOwner || !FOR_OWNER.has(shown))) near.set(shown, far)
  }
  const closest = Math.min(...near.values())
  return [...near].filter(([, far]) => far === closest).map(([name]) => name).slice(0, 2)
}
