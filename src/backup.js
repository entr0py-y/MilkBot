import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { dayOf } from './activity.js'
import { DATA_DIR } from './config.js'
import { growSavings, SCALE, tenfold } from './tenfold.js'

const KEEP = 7

/** Sunday evening on this device's clock. Late enough for a bot that was off at 8 to still make it. */
export function isWeeklyTime(time) {
  const date = new Date(time)
  return date.getDay() === 0 && date.getHours() >= 20 && date.getHours() < 23
}
// Never the WhatsApp login, the keys or what people said, apart from the lines they saved with /lore. The rest can be set up again, and shouldn't travel.
const PARTS = { state: 'state.json', coins: 'coins.json', poke: 'poke.json', stones: 'stones.json', lore: 'lore.json', people: 'people.json', usage: 'usage.json', matchbets: 'matchbets.json', lottery: 'lottery.json', bounties: 'bounties.json' }

/** One part of a backup. Those from before everything became ten times as big have no scale written in them, and grow here. */
const partOf = (backup, part) => backup[part] && backup.scale !== SCALE ? tenfold(PARTS[part], backup[part]) : backup[part]

/** A copy of the settings and coins per day, for a week. */
export function createBackup({ data = DATA_DIR, now = Date.now } = {}) {
  const dir = path.join(data, 'backups')
  const list = () => existsSync(dir) ? readdirSync(dir).filter(name => /^backup-\d{4}-\d\d-\d\d\.json$/.test(name)).sort() : []

  return {
    list,
    /** Writes today's copy and returns { name, content }. */
    make() {
      const parts = Object.entries(PARTS).filter(([, file]) => existsSync(path.join(data, file)))
        .map(([part, file]) => [part, JSON.parse(readFileSync(path.join(data, file), 'utf8'))])
      const name = `backup-${dayOf(now())}.json`
      const content = JSON.stringify({ made: new Date(now()).toISOString(), scale: SCALE, ...Object.fromEntries(parts) }, null, 1)
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      writeFileSync(path.join(dir, `${name}.tmp`), content, { mode: 0o600 })
      renameSync(path.join(dir, `${name}.tmp`), path.join(dir, name))
      for (const old of list().slice(0, -KEEP)) rmSync(path.join(dir, old))
      return { name, content }
    },
    isDue: () => !list().includes(`backup-${dayOf(now())}.json`)
  }
}

/** What the newest daily copy has for a file, as { day, data }. Null when there's none. */
export function lastCopy(file) {
  const data = path.dirname(file), part = Object.keys(PARTS).find(key => PARTS[key] === path.basename(file))
  for (const name of part ? createBackup({ data }).list().reverse() : []) {
    try {
      const found = partOf(JSON.parse(readFileSync(path.join(data, 'backups', name), 'utf8')), part)
      if (found) return { day: name.slice(7, 17), data: found }
    } catch { /* That one can't be read either. */ }
  }
  return null
}

/** Puts a backup back. The bot has to be off, or it would write over it. What was there is kept next to it. */
export function restoreBackup(file, data = DATA_DIR) {
  const backup = JSON.parse(readFileSync(file, 'utf8'))
  if (!backup.made || !Array.isArray(backup.state?.groups) || !Array.isArray(backup.state?.users)) throw new Error('That is not a backup of this bot.')
  const restored = Object.entries(PARTS).filter(([part]) => backup[part])
  // Or a new phone would multiply what's restored here once more when the bot starts.
  growSavings(data)
  for (const [part, name] of restored) writeFileSync(path.join(data, `${name}.tmp`), JSON.stringify(partOf(backup, part), null, 2), { mode: 0o600 })
  for (const [, name] of restored) {
    const target = path.join(data, name), aside = `${target}.before-restore`
    // Restoring twice must not throw away what was there before the first time.
    if (existsSync(target)) renameSync(target, existsSync(aside) ? `${aside}-${Date.now()}` : aside)
    renameSync(`${target}.tmp`, target)
  }
  return { made: backup.made, parts: restored.map(([part]) => part) }
}

// sh phone/bot restore <file>
if (process.argv[1] === import.meta.filename) {
  try {
    const { made, parts } = restoreBackup(process.argv[2])
    console.log(`Restored ${parts.join(' and ')} from ${made}.`)
  } catch (error) {
    console.error(`Nothing was changed: ${error.message}`)
    process.exit(1)
  }
}
