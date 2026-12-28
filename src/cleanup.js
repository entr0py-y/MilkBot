import { open, readdir, rm, stat, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

/** Folders the bot makes for one download or one conversion. A crash in the middle leaves them behind. */
const LEFTOVER = /^wa-(?:bot|song|post|effect)-|^wa-song-cache$/
/** Anything touched this recently may still be in use. */
const BUSY_MS = 60 * 60_000
/** A log past this size is cut down to its newest part. */
const LOG_MAX = 5_000_000, LOG_KEEP = 1_000_000
const LOGS = ['bot.log', 'bot.log.old']

/** Whether it's time for the nightly clean: once a day, in the hour after midnight. */
export const isCleaningTime = (now, last) => new Date(now).getHours() === 0 && last !== new Date(now).toDateString()

/** The total size of a file or a folder. */
async function sizeOf(where) {
  const info = await stat(where)
  if (!info.isDirectory()) return info.size
  let total = 0
  for (const name of await readdir(where)) total += await sizeOf(path.join(where, name)).catch(() => 0)
  return total
}

/** Keeps only the newest part of a big log, starting at a whole line. */
async function trimLog(file) {
  const { size } = await stat(file)
  if (size <= LOG_MAX) return 0
  const handle = await open(file, 'r')
  let tail
  try {
    const buffer = Buffer.alloc(LOG_KEEP)
    const { bytesRead } = await handle.read(buffer, 0, LOG_KEEP, size - LOG_KEEP)
    tail = buffer.subarray(0, bytesRead)
  } finally {
    await handle.close()
  }
  const start = tail.indexOf(10) + 1
  tail = tail.subarray(start)
  await truncate(file, 0)
  await writeFile(file, tail, { flag: 'a' })
  return size - tail.length
}

/** Deletes leftover temp folders and cuts down big logs. Says how many things went and how many bytes that freed. */
export async function cleanUp({ temp = tmpdir(), data = 'data', now = Date.now() } = {}) {
  let removed = 0, freed = 0
  for (const name of await readdir(temp).catch(() => [])) {
    if (!LEFTOVER.test(name)) continue
    const where = path.join(temp, name)
    try {
      if (now - (await stat(where)).mtimeMs < BUSY_MS) continue
      const size = await sizeOf(where)
      await rm(where, { recursive: true, force: true })
      removed++, freed += size
    } catch {}
  }
  for (const log of LOGS) {
    const cut = await trimLog(path.join(data, log)).catch(() => 0)
    if (cut) removed++, freed += cut
  }
  return { removed, freed }
}
