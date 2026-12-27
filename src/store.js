import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { lastCopy } from './backup.js'

/** Files that couldn't be read, as { name, day }, so the owner can hear about it. `day` is the copy that took its place, if there was one. */
export const damaged = []

/** Reads a small JSON file. A damaged one is kept aside, and the copy from the last daily backup takes its place. Without that it starts fresh. */
export function readSafely(file) {
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'))
    if (!data || typeof data !== 'object') throw new Error('There is nothing in it.')
    return data
  } catch (error) {
    if (error.code === 'ENOENT') return {}
    renameSync(file, `${file}.broken`)
    const copy = lastCopy(file)
    console.error(`Could not read a data file, ${copy ? 'going back to the last copy' : 'starting fresh'} and keeping the old one aside.`)
    damaged.push({ name: path.basename(file), day: copy?.day })
    return copy?.data ?? {}
  }
}

/** Writes a file whole, so a crash halfway leaves the old one. */
export function writeSafely(file, content) {
  writeFileSync(`${file}.tmp`, content, { mode: 0o600 })
  renameSync(`${file}.tmp`, file)
}

/** A small JSON file that is read once and written whole. */
export function openStore(file) {
  const data = readSafely(file)
  return { data, save() { writeSafely(file, JSON.stringify(data)) } }
}
