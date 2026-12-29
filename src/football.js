/** Football scores from ESPN's public scoreboard, which needs no key. */
const API = 'https://site.api.espn.com/apis/site/v2/sports/soccer'
const SEARCH = 'https://site.api.espn.com/apis/common/v3/search?type=team&sport=soccer&limit=10&query='
const TIMEOUT = 10_000
const MOST_LINES = 12
const DAY = 24 * 60 * 60_000
/** A team's last result is only news for this long. */
const RECENT = 10 * DAY
const COMING_OF_ONE_TEAM = 2
/** Words that half the clubs have in their name. Alone they don't say which team is meant, so no bet goes on a guess. */
const SHARED = new Set(['real', 'united', 'city', 'club', 'sporting', 'town'])
/** Youth and women's sides go by the same name as the club, and ESPN often lists them first. */
const YOUTH = /\bu ?\d\d\b/i
const WOMEN = /\.w(?:\.|champions|wc|world)/
/** The most a bet can pay, times what went in. */
const MOST_PAID = 10
/** How many days ahead there is something to bet on, besides each league's next match day. */
const DAYS_AHEAD = 3
/** Which team a name means hardly ever changes, so it is only looked up once. */
const FOUND = new Map()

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

/** An American price like "-125" or 310 as what comes back for one coin, or 0 when it isn't one. */
function decimal(price) {
  const number = /^even$/i.test(price) ? 100 : Number(price)
  if (!Number.isFinite(number) || Math.abs(number) < 100) return 0
  return Math.min(MOST_PAID, Math.round((number > 0 ? 1 + number / 100 : 1 - 100 / number) * 100) / 100)
}

/** What a home win, a draw and an away win pay, going by the bookmaker's prices the scoreboard shows. Null without all three. */
function oddsOf(game) {
  const odds = game.odds?.[0], price = side => side?.close?.odds ?? side?.open?.odds
  const home = decimal(price(odds?.moneyline?.home)), away = decimal(price(odds?.moneyline?.away))
  const draw = decimal(odds?.drawOdds?.moneyLine ?? price(odds?.moneyline?.draw))
  return home && draw && away ? { home, draw, away } : null
}

/** The matches of a scoreboard or a team's schedule, in one shape. `known` gives the big leagues their short name and place, by ESPN's number for them. */
function matchesOf(answer, known = new Map()) {
  return (answer?.events ?? []).flatMap(event => {
    const game = event.competitions?.[0], sides = game?.competitors ?? []
    const home = sides.find(side => side.homeAway === 'home'), away = sides.find(side => side.homeAway === 'away')
    if (!home?.team || !away?.team) return []
    // A schedule has the score as an object, and the state of the match inside it.
    const side = ({ team, score, shootoutScore }) => ({
      id: String(team.id), name: tidy(team.shortDisplayName || team.displayName), full: tidy(team.displayName), abbr: tidy(team.abbreviation),
      score: score?.displayValue ?? score ?? '', pens: shootoutScore ?? score?.shootoutScore
    })
    const type = (event.status ?? game.status)?.type ?? {}
    const league = known.get(/~l:(\d+)/.exec(event.uid)?.[1] ?? String(answer.leagues?.[0]?.id)) ??
      { league: tidy(game.altGameNote || event.league?.shortName || answer.leagues?.[0]?.name || 'Football'), rank: LEAGUES.length }
    return [{ id: event.id, at: Date.parse(event.date), ...league, state: type.state, status: type.name, detail: tidy(type.shortDetail), home: side(home), away: side(away), odds: oddsOf(game) }]
  })
}

async function ask(url, fetchImpl) {
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT) })
  if (!response.ok) throw new Error(`The score website said ${response.status}.`)
  return response.json()
}

/** All these at once. What fails is left undefined, unless all of it does. */
async function askAll(paths, fetchImpl) {
  const answers = await Promise.allSettled(paths.map(path => ask(`${API}/${path}`, fetchImpl)))
  if (answers.every(({ status }) => status === 'rejected')) throw answers[0].reason
  return answers.map(({ value }) => value)
}

const once = matches => [...new Map(matches.toReversed().map(match => [match.id, match])).values()]

/** Every match on these leagues' boards and on today's list of everything, each one once. */
async function matchesFrom(leagues, withAll, fetchImpl) {
  const answers = await askAll([...leagues.map(([slug]) => `${slug}/scoreboard`), ...(withAll ? ['all/scoreboard'] : [])], fetchImpl)
  const known = knownFrom(leagues, answers)
  return once(answers.flatMap(answer => matchesOf(answer, known)))
}

/** Each league's short name and place by ESPN's number for it, from the answers that start with these leagues' boards. */
const knownFrom = (leagues, answers) => new Map(leagues.flatMap(([slug, name], at) => {
  const id = answers[at]?.leagues?.[0]?.id
  return id ? [[String(id), { league: name, rank: LEAGUES.findIndex(([each]) => each === slug) }]] : []
}))

/** The matches of the big leagues that haven't started and have prices, soonest first. Each has `odds` as { home, draw, away }. */
export async function upcomingMatches({ fetchImpl = fetch, now = Date.now } = {}) {
  const at = now()
  const days = Array.from({ length: DAYS_AHEAD }, (_, ahead) => new Date(at + (ahead + 1) * DAY).toISOString().slice(0, 10).replaceAll('-', ''))
  const answers = await askAll([...LEAGUES.map(([slug]) => `${slug}/scoreboard`), 'all/scoreboard', ...days.map(day => `all/scoreboard?dates=${day}`)], fetchImpl)
  const known = knownFrom(LEAGUES, answers)
  return once(answers.flatMap(answer => matchesOf(answer, known)))
    .filter(match => match.rank < LEAGUES.length && match.status === 'STATUS_SCHEDULED' && match.odds && match.at > at)
    .sort((a, b) => a.at - b.at || a.rank - b.rank)
}

/** The teams a name means among these matches, each as { team, side, match } of its soonest one. An exact name beats a part of one. */
export function teamsNamed(matches, asked) {
  const typed = plain(asked)
  if (!typed) return []
  // As typed, and as the full name when that's a nickname.
  const said = [typed, ...(NICKNAMES[typed] ? [plain(NICKNAMES[typed])] : [])]
  const sides = matches.flatMap(match => ['home', 'away'].map(side => ({ team: match[side], side, match })))
  const exact = sides.filter(({ team }) => [team.name, team.full, team.abbr].some(name => said.includes(plain(name))))
  const partial = typed.length < 3 || SHARED.has(typed) ? [] : sides.filter(({ team }) => [team.name, team.full].some(name => said.some(words => ` ${plain(name)}`.includes(` ${words}`))))
  const found = exact.length ? exact : partial
  // Each team once, with its soonest match.
  return found.filter((each, at) => found.findIndex(other => other.team.id === each.team.id) === at)
}

/**
 * How a match ended, as { result, score } where `result` is 'home', 'draw' or 'away' by the score when play ended, without penalties.
 * { result: 'void' } when it was called off, and null while there's no result yet.
 */
export async function matchResult(id, { fetchImpl = fetch } = {}) {
  const answer = await ask(`${API}/all/summary?event=${encodeURIComponent(id)}`, fetchImpl)
  const game = answer?.header?.competitions?.[0], type = game?.status?.type ?? {}
  if (/POSTPONED|CANCEL|ABANDON|FORFEIT/i.test(type.name)) return { result: 'void' }
  const [home, away] = ['home', 'away'].map(side => game?.competitors?.find(each => each.homeAway === side)?.score)
  if (!type.completed || type.state !== 'post' || !/^\d+$/.test(home) || !/^\d+$/.test(away)) return null
  return { result: Number(home) === Number(away) ? 'draw' : Number(home) > Number(away) ? 'home' : 'away', score: `${home}-${away}` }
}

export const kickoff = at => new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }).format(at)
const dayOfMonth = at => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(at)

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

/** ESPN's number for the team a name means, or nothing. */
async function findTeam(name, { fetchImpl, found }) {
  if (!found.has(name)) {
    const { items = [] } = await ask(`${SEARCH}${encodeURIComponent(name)}`, fetchImpl)
    const team = items.find(item => !YOUTH.test(item.displayName) && !WOMEN.test(item.defaultLeagueSlug ?? item.league ?? ''))
    if (!team) return ''
    if (found.size > 500) found.clear()
    found.set(name, String(team.id))
  }
  return found.get(name)
}

/** One team's, in every competition: what's on, the last result and what's next. */
async function ofOneTeam(team, now, fetchImpl) {
  // Today's list is needed whoever the team is, so it's asked for while the team is still being looked up.
  const todays = askAll(['all/scoreboard'], fetchImpl).then(([today]) => today, () => undefined)
  const id = await team
  if (!id) return []
  const [played, coming] = await askAll([`all/teams/${id}/schedule`, `all/teams/${id}/schedule?fixture=true`], fetchImpl)
  // It has the live score and clock, so it comes first.
  const today = await todays
  const theirs = once([today, played, coming].flatMap(answer => matchesOf(answer)))
    .filter(({ home, away }) => home.id === id || away.id === id).sort((a, b) => a.at - b.at)
  const results = theirs.filter(match => match.state === 'post' && now - match.at < RECENT)
  return [...theirs.filter(match => match.state === 'in'), ...results.slice(-1), ...theirs.filter(match => match.state === 'pre').slice(0, COMING_OF_ONE_TEAM)]
}

/**
 * What to say for "/score", "/score epl" or "/score arsenal": the matches as text, or '' when there are none to tell about.
 * Throws when the website doesn't answer.
 */
export async function footballScores(asked = '', { fetchImpl = fetch, now = Date.now, found = FOUND } = {}) {
  const said = plain(asked), at = now()
  const league = LEAGUES.find(([, ...names]) => names.map(plain).includes(said))
  if (league) return listed((await matchesFrom([league], false, fetchImpl)).sort(order).slice(0, MOST_LINES), at)

  if (said) return listed(await ofOneTeam(findTeam(NICKNAMES[said] ?? said, { fetchImpl, found }), at, fetchImpl), at)
  // Without a name: the big leagues' matches that are on, just were or are about to be, and else their next ones.
  // Smaller leagues only when the big ones have nothing at all.
  const all = await matchesFrom(LEAGUES, true, fetchImpl)
  const isNear = match => match.state === 'in' || (at - match.at < DAY && match.at - at < 1.5 * DAY)
  const big = all.filter(match => match.rank < LEAGUES.length), near = big.filter(isNear).sort(order)
  const next = big.filter(match => match.at > at).sort((a, b) => a.at - b.at)
  const shown = near.length ? near : next.length ? next : all.filter(isNear).sort(order)
  return listed(shown.slice(0, MOST_LINES), at)
}
