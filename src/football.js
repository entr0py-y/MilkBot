/** Football scores from ESPN's public scoreboard, which needs no key. */
const API = 'https://site.api.espn.com/apis/site/v2/sports/soccer'
const TIMEOUT = 10_000
const MOST_LINES = 12
const DAY = 24 * 60 * 60_000
/** How far back and ahead a team's matches are looked for. The leagues' own boards only show their latest round. */
const DAYS_BACK = 4
const DAYS_AHEAD = 10
const COMING_OF_ONE_TEAM = 2
/** Youth and women's sides, which go by the same name as the club. */
const OTHER_SIDE = /women|femen|femin|frauen|youth|\bu ?\d\d\b/i

/** The big ones, best first, with what people call them. */
const LEAGUES = [
  ['fifa.world', 'World Cup', 'world cup', 'worldcup', 'wc'],
  ['uefa.champions', 'Champions League', 'champions league', 'ucl', 'cl'],
  ['eng.1', 'Premier League', 'premier league', 'epl', 'pl', 'england'],
  ['esp.1', 'La Liga', 'la liga', 'laliga', 'spain'],
  ['ita.1', 'Serie A', 'serie a', 'seriea', 'italy'],
  ['ger.1', 'Bundesliga', 'bundesliga', 'germany'],
  ['fra.1', 'Ligue 1', 'ligue 1', 'ligue1', 'france'],
  ['uefa.europa', 'Europa League', 'europa league', 'europa', 'uel'],
  ['uefa.nations', 'Nations League', 'nations league'],
  ['eng.fa', 'FA Cup', 'fa cup', 'facup'],
  ['ind.1', 'Indian Super League', 'indian super league', 'isl', 'india'],
  ['ksa.1', 'Saudi Pro League', 'saudi pro league', 'saudi', 'spl'],
  ['usa.1', 'MLS', 'mls']
]
/** Short names for teams that ESPN wouldn't know. */
const NICKNAMES = {
  barca: 'barcelona', 'man u': 'manchester united', manu: 'manchester united', 'man utd': 'manchester united', 'man united': 'manchester united', 'man city': 'manchester city',
  spurs: 'tottenham', juve: 'juventus', inter: 'internazionale', 'inter milan': 'internazionale', atleti: 'atletico', wolves: 'wolverhampton', gunners: 'arsenal'
}

/** Without accents, capitals or dots, so "atletico" finds "Atlético". */
const plain = text => String(text ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const tidy = text => String(text ?? '').replace(/[*_~`\n]/g, '').trim()

/** The matches of one scoreboard, in one shape. `known` gives the big leagues their short name and place, by ESPN's number for them. */
function matchesOf(answer, known) {
  return (answer?.events ?? []).flatMap(event => {
    const game = event.competitions?.[0], sides = game?.competitors ?? []
    const home = sides.find(side => side.homeAway === 'home'), away = sides.find(side => side.homeAway === 'away')
    if (!home?.team || !away?.team) return []
    const side = ({ team, score, shootoutScore }) => ({
      name: tidy(team.shortDisplayName || team.displayName),
      names: [team.displayName, team.shortDisplayName, team.name, team.location, team.abbreviation].map(plain).filter(Boolean),
      score: score ?? '', pens: shootoutScore
    })
    const type = event.status?.type ?? {}
    const league = known.get(/~l:(\d+)/.exec(event.uid)?.[1] ?? String(answer.leagues?.[0]?.id)) ??
      { league: tidy(game.altGameNote || answer.leagues?.[0]?.name || 'Football'), rank: LEAGUES.length }
    return [{ id: event.id, at: Date.parse(event.date), ...league, state: type.state, status: type.name, detail: tidy(type.shortDetail), home: side(home), away: side(away) }]
  })
}

async function board(path, fetchImpl) {
  const response = await fetchImpl(`${API}/${path}`, { signal: AbortSignal.timeout(TIMEOUT) })
  if (!response.ok) throw new Error(`The score website said ${response.status}.`)
  return response.json()
}

/** Every match on these leagues' boards and on the list of everything for each day, each one once. What fails is left out, unless all of it does. */
async function matchesFrom(leagues, days, fetchImpl) {
  const paths = [...leagues.map(([slug]) => `${slug}/scoreboard`), ...days.map(day => `all/scoreboard${day && `?dates=${day}`}`)]
  const answers = await Promise.allSettled(paths.map(path => board(path, fetchImpl)))
  if (answers.every(({ status }) => status === 'rejected')) throw answers[0].reason
  const known = new Map(leagues.flatMap(([slug, name], at) => {
    const id = answers[at].value?.leagues?.[0]?.id
    return id ? [[String(id), { league: name, rank: LEAGUES.findIndex(([each]) => each === slug) }]] : []
  }))
  const seen = new Map()
  for (const match of answers.flatMap(({ value }) => matchesOf(value, known))) if (!seen.has(match.id)) seen.set(match.id, match)
  return [...seen.values()]
}

const kickoff = at => new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }).format(at)
const dayOfMonth = at => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(at)
/** A day the way ESPN wants it, like 20261228. */
const stamp = at => new Date(at).toISOString().slice(0, 10).replaceAll('-', '')

function line({ state, status, detail, at, home, away }, now) {
  const pens = home.pens !== undefined && away.pens !== undefined ? ` (${home.pens}-${away.pens} pens)` : ''
  if (state === 'in') return `🔴 ${home.name} *${home.score}-${away.score}* ${away.name} · ${detail}${pens}`
  // A result from days ago says which day, so it isn't taken for today's.
  if (state === 'post' && !/POSTPONED|CANCEL|ABANDON/i.test(status)) return `${home.name} *${home.score}-${away.score}* ${away.name} · ${detail}${pens}${now - at > 1.5 * DAY ? `, ${dayOfMonth(at)}` : ''}`
  return `${home.name} v ${away.name} · ${status === 'STATUS_SCHEDULED' ? kickoff(at) : detail}`
}

/** Live ones first, then by how big the league is. */
const order = (a, b) => (b.state === 'in') - (a.state === 'in') || a.rank - b.rank || a.at - b.at

/** The matches under the name of their league. */
function listed(matches, now) {
  const leagues = new Map()
  for (const match of matches) leagues.set(match.league, [...leagues.get(match.league) ?? [], match])
  return [...leagues].map(([name, games]) => [`*${name}*`, ...games.sort((a, b) => (b.state === 'in') - (a.state === 'in') || a.at - b.at).map(match => line(match, now))].join('\n')).join('\n\n')
}

/** One team's: what's on, the last result and what's next. */
function ofOneTeam(matches, said, now) {
  const team = plain(NICKNAMES[said] ?? said)
  const plays = ({ names }) => names.some(name => name === team || (team.length > 2 && ` ${name} `.includes(` ${team} `)))
  let theirs = matches.filter(match => plays(match.home) || plays(match.away))
  // The club's main side is what people mean, when it has a match at all.
  const main = theirs.filter(match => !OTHER_SIDE.test([match.league, ...match.home.names, ...match.away.names].join(' ')))
  if (main.length) theirs = main
  theirs.sort((a, b) => a.at - b.at)
  const results = theirs.filter(match => match.state === 'post' && now - match.at < (DAYS_BACK + 6) * DAY)
  return [...theirs.filter(match => match.state === 'in'), ...results.slice(-1), ...theirs.filter(match => match.state === 'pre').slice(0, COMING_OF_ONE_TEAM)]
}

/**
 * What to say for "/score", "/score epl" or "/score arsenal": the matches as text, or '' when there are none to tell about.
 * Throws when the website doesn't answer.
 */
export async function footballScores(asked = '', { fetchImpl = fetch, now = Date.now } = {}) {
  const said = plain(asked), at = now()
  const league = LEAGUES.find(([, ...names]) => names.map(plain).includes(said))
  if (league) return listed((await matchesFrom([league], [], fetchImpl)).sort(order).slice(0, MOST_LINES), at)

  if (said) {
    const days = Array.from({ length: DAYS_BACK + DAYS_AHEAD + 1 }, (_, index) => stamp(at + (index - DAYS_BACK) * DAY))
    return listed(ofOneTeam(await matchesFrom(LEAGUES, days, fetchImpl), said, at), at)
  }
  // Without a name: the big leagues' matches that are on, just were or are about to be, and else their next ones.
  // Smaller leagues only when the big ones have nothing at all.
  const all = await matchesFrom(LEAGUES, [''], fetchImpl)
  const isNear = match => match.state === 'in' || (at - match.at < DAY && match.at - at < 1.5 * DAY)
  const big = all.filter(match => match.rank < LEAGUES.length), near = big.filter(isNear).sort(order)
  const next = big.filter(match => match.at > at).sort((a, b) => a.at - b.at)
  const shown = near.length ? near : next.length ? next : all.filter(isNear).sort(order)
  return listed(shown.slice(0, MOST_LINES), at)
}
