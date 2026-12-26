import { readFileSync, renameSync, writeFileSync } from 'node:fs'

/** A small JSON file that is read once and written whole. A damaged one is kept aside instead of being overwritten. */
export function openStore(file) {
  let data = {}
  try {
    data = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    if (error.code !== 'ENOENT') {
      console.error('Could not read a data file, starting fresh and keeping the old one aside.')
      renameSync(file, `${file}.broken`)
    }
  }
  return {
    data,
    save() {
      writeFileSync(`${file}.tmp`, JSON.stringify(data), { mode: 0o600 })
      renameSync(`${file}.tmp`, file)
    }
  }
}
