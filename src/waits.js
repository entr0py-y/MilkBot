import path from 'node:path'
import { DATA_DIR } from './config.js'
import { openStore } from './store.js'

/** How many of the last times the average is made of. */
const KEPT = 10
/** A first guess in seconds, for until a command has run a few times. */
const FIRST = { song: 8, flac: 12, alac: 18, download: 8, audio: 8 }

/** How long the slow commands usually take, to tell whoever is waiting. */
export function createWaits({ store = openStore(path.join(DATA_DIR, 'waits.json')) } = {}) {
  const { data } = store
  let changed = false
  return {
    /** In seconds. */
    usual(name) {
      const times = Array.isArray(data[name]) && data[name].length ? data[name] : [FIRST[name]]
      return Math.max(1, Math.round(times.reduce((sum, time) => sum + time, 0) / times.length))
    },
    /** One that worked, in milliseconds. */
    took(name, ms) {
      data[name] = [...(Array.isArray(data[name]) ? data[name] : []), Math.round(ms / 100) / 10].slice(-KEPT)
      changed = true
    },
    save() {
      if (!changed) return
      store.save()
      changed = false
    }
  }
}
