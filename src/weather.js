/** Weather and air from Open-Meteo, which needs no key. It only gets the name of the place. */
const PLACES = 'https://geocoding-api.open-meteo.com/v1/search?count=1&language=en&format=json&name='
const FORECAST = 'https://api.open-meteo.com/v1/forecast?current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=2'
const AIR = 'https://air-quality-api.open-meteo.com/v1/air-quality?current=us_aqi'
const TIMEOUT = 10_000
/** Where a place is never changes, so it is only looked up once. */
const FOUND = new Map()
const MOST_FOUND = 200
/** What people call places that the search only knows by their official name. */
const NICKNAMES = { dilli: 'delhi', blr: 'bengaluru', bombay: 'mumbai', vizag: 'visakhapatnam', nyc: 'new york', ncr: 'delhi' }

async function ask(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT) })
  if (!response.ok) throw new Error(`Open-Meteo answered ${response.status}`)
  return response.json()
}

/** The codes weather stations use, as [emoji, words]. */
export function skyOf(code, isDay = true) {
  if (code === 0) return [isDay ? '☀️' : '🌙', 'clear']
  if (code <= 2) return [isDay ? '🌤️' : '🌙', 'mostly clear']
  if (code === 3) return ['☁️', 'cloudy']
  if (code === 45 || code === 48) return ['🌫️', 'foggy']
  if (code >= 51 && code <= 57) return ['🌦️', 'drizzle']
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return ['🌧️', code === 65 || code === 82 ? 'heavy rain' : 'rain']
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return ['❄️', 'snow']
  if (code >= 95) return ['⛈️', 'thunderstorms']
  return ['🌡️', 'no idea what the sky is doing']
}

export const airOf = aqi => aqi <= 50 ? 'good' : aqi <= 100 ? 'okay' : aqi <= 150 ? 'not great' : aqi <= 200 ? 'unhealthy' : aqi <= 300 ? 'very unhealthy' : 'hazardous'

/** "in delhi today" is about delhi. */
export const readPlace = text => text.replace(/[*_~`?!]/g, '').replace(/^\s*(?:in|of|at|for)\s+/i, '').replace(/\s+(?:today|tomorrow|now|right now|weather)\s*$/i, '').replace(/\s+/g, ' ').trim().slice(0, 60)

/** The weather now, today and tomorrow, or null when there is no such place. */
export async function weatherIn(place, get = ask) {
  const key = place.toLowerCase(), name = Object.hasOwn(NICKNAMES, key) ? NICKNAMES[key] : key
  let spot = FOUND.get(name)
  if (!spot) {
    spot = (await get(PLACES + encodeURIComponent(name))).results?.[0]
    if (!spot) return null
    if (FOUND.size >= MOST_FOUND) FOUND.delete(FOUND.keys().next().value)
    FOUND.set(name, spot)
  }
  const where = `&latitude=${spot.latitude}&longitude=${spot.longitude}`
  // The air is a bonus, so the weather comes without it too.
  const [{ current, daily }, air] = await Promise.all([get(FORECAST + where), get(AIR + where).catch(() => null)])
  const degrees = value => `${Math.round(value) || 0}°`
  const [emoji, sky] = skyOf(current.weather_code, current.is_day !== 0), aqi = air?.current?.us_aqi
  const day = (title, index) => {
    const rain = daily.precipitation_probability_max[index]
    return `*${title}* ${degrees(daily.temperature_2m_min[index])} to ${degrees(daily.temperature_2m_max[index])}, ${skyOf(daily.weather_code[index])[1]}${rain > 0 ? `, ${rain}% chance of rain` : ''}`
  }
  return [
    `${emoji} *${[...new Set([spot.name, spot.country].filter(Boolean))].join(', ')}*`,
    `*now* ${degrees(current.temperature_2m)}, feels like ${degrees(current.apparent_temperature)}, ${sky}`,
    day('today', 0),
    day('tomorrow', 1),
    ...(Number.isFinite(aqi) ? [`*air* ${Math.round(aqi)} us aqi, ${airOf(aqi)}`] : [])
  ].join('\n')
}
