/** Football scores from ESPN's public scoreboard, which needs no key. */
const API = 'https://site.api.espn.com/apis/site/v2/sports/soccer'
const SEARCH = 'https://site.api.espn.com/apis/common/v3/search?type=team&sport=soccer&limit=10&query='
const TIMEOUT = 10_000
const MOST_LINES = 12
const DAY = 24 * 60 * 60_000
/** A team's last result is only news for this long. */
const RECENT = 10 * DAY
const COMING_OF_ONE_TEAM = 2
/** Youth and women's sides go by the same name as the club, and ESPN often lists them first. */
const YOUTH = /\bu ?\d\d\b/i
const WOMEN = /\.w(?:\.|champions|wc|world)/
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

/** The matches of a scoreboard or a team's schedule, in one shape. `known` gives the big leagues their short name and place, by ESPN's number for them. */
function matchesOf(answer, known = new Map()) {
  return (answer?.events ?? []).flatMap(event => {
    const game = event.competitions?.[0], sides = game?.competitors ?? []
    const home = sides.find(side => side.homeAway === 'home'), away = sides.find(side => side.homeAway === 'away')
    if (!home?.team || !away?.team) return []
    // A schedule has the score as an object, and the state of the match inside it.
    const side = ({ team, score, shootoutScore }) => ({
      id: String(team.id), name: tidy(team.shortDisplayName || team.displayName),
      score: score?.displayValue ?? score ?? '', pens: shootoutScore ?? score?.shootoutScore
    })
    const type = (event.status ?? game.status)?.type ?? {}
    const league = known.get(/~l:(\d+)/.exec(event.uid)?.[1] ?? String(answer.leagues?.[0]?.id)) ??
      { league: tidy(game.altGameNote || event.league?.shortName || answer.leagues?.[0]?.name || 'Football'), rank: LEAGUES.length }
    return [{ id: event.id, at: Date.parse(event.date), ...league, state: type.state, status: type.name, detail: tidy(type.shortDetail), home: side(home), away: side(away) }]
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
  const known = new Map(leagues.flatMap(([slug, name], at) => {
    const id = answers[at]?.leagues?.[0]?.id
    return id ? [[String(id), { league: name, rank: LEAGUES.findIndex(([each]) => each === slug) }]] : []
  }))
  return once(answers.flatMap(answer => matchesOf(answer, known)))
}

const kickoff = at => new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }).format(at)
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
