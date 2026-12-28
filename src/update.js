import { execFile } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { DATA_DIR } from './config.js'

const run = promisify(execFile)
const ROOT = path.resolve(import.meta.dirname, '..')
/** What an update replaces. Everything else in the folder, like data and .env, belongs to this device. */
const PARTS = ['src', 'test', 'phone', 'fonts', 'package.json', 'package-lock.json', 'README.md']
const MAX_BYTES = 30_000_000
/** The launcher starts the bot again right away after this exit code. */
export const RESTART = 75

const readJson = file => JSON.parse(readFileSync(file, 'utf8'))
const cleanLine = text => {
  const line = String(text ?? '').replace(/[\p{Cf}\u2800\u3164]/gu, '').replace(/^\s*[-*•]\s*/, '').replace(/\s+/g, ' ').trim()
  return line.length > 100 ? `${line.slice(0, 100).replace(/\s+\S*$/, '')}...` : line
}
const commitNotes = message => {
  // A line that starts with spaces goes on with the one before.
  const lines = String(message ?? '').split('\n').slice(1).join('\n').replace(/\n {2,}(?![-*•\s])/g, ' ').split('\n').map(cleanLine)
    .filter(line => line && !/^(?:co-authored-by|signed-off-by|reviewed-by):/i.test(line))
  return lines.slice(0, 6)
}

/**
 * Updates the bot from its own GitHub repo, the one named in package.json.
 * The launcher in phone/bot goes back to the previous version if the new one crashes before it connects.
 */
export function createUpdate({ root = ROOT, data = DATA_DIR, get = fetch } = {}) {
  const file = name => path.join(data, name)
  const repo = readJson(path.join(root, 'package.json')).repository?.match(/^github:([\w.-]+\/[\w.-]+)$/)?.[1]
  const current = () => existsSync(file('version')) ? readFileSync(file('version'), 'utf8').trim() : ''

  return {
    current,
    /** The newest version as { sha, title, notes }, or null when this one is it. */
    async check() {
      if (!repo) throw new Error('No GitHub repo is set in package.json.')
      const response = await get(`https://api.github.com/repos/${repo}/commits/main`, { signal: AbortSignal.timeout(10_000) })
      if (!response.ok) throw new Error(`GitHub answered ${response.status}`)
      const { sha, commit } = await response.json()
      if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error('GitHub sent no version')
      const installed = current()
      if (sha === installed) return null
      const title = commit.message.split('\n')[0].slice(0, 120)
      let notes = commitNotes(commit.message)
      if (/^[0-9a-f]{40}$/.test(installed)) {
        try {
          const compare = await get(`https://api.github.com/repos/${repo}/compare/${installed}...${sha}`, { signal: AbortSignal.timeout(5_000) })
          if (compare.ok) {
            const { commits = [] } = await compare.json()
            const titles = commits.map(entry => cleanLine(entry?.commit?.message?.split('\n')[0])).filter(title => title && !/^Merge /.test(title))
            if (titles.length > 1) notes = titles.length > 6 ? [...titles.slice(-5), `and ${titles.length - 5} more`] : titles
          }
        } catch { /* Keep the commit body notes when compare isn't reachable. */ }
      }
      if (!notes.length && title) notes = [cleanLine(title)]
      return { sha, title, notes }
    },
    /** Downloads a version, tries it out next to the running one, and only then swaps them. The bot has to restart afterwards. */
    async install({ sha, title, notes = [] }) {
      const fresh = file('update'), previous = file('previous')
      rmSync(fresh, { recursive: true, force: true })
      mkdirSync(fresh, { recursive: true })
      try {
        const response = await get(`https://codeload.github.com/${repo}/tar.gz/${sha}`, { signal: AbortSignal.timeout(60_000) })
        if (!response.ok) throw new Error(`GitHub answered ${response.status}`)
        const archive = Buffer.from(await response.arrayBuffer())
        if (archive.length > MAX_BYTES) throw new Error('The download is too big')
        writeFileSync(path.join(fresh, 'code.tgz'), archive)
        await run('tar', ['-xzf', path.join(fresh, 'code.tgz'), '--strip-components=1', '-C', fresh])
        const missing = PARTS.filter(part => !existsSync(path.join(fresh, part)))
        if (missing.length) throw new Error(`The download has no ${missing.join(', ')}`)

        // New libraries need the longer setup from the README, because one of them has no Android build.
        const wants = JSON.stringify(readJson(path.join(fresh, 'package.json')).dependencies)
        if (wants !== JSON.stringify(readJson(path.join(root, 'package.json')).dependencies)) throw Object.assign(new Error('The new version needs other libraries'), { needsSetup: true })

        const sources = readdirSync(path.join(fresh, 'src')).filter(name => name.endsWith('.js'))
        for (const name of sources) await run(process.execPath, ['--check', path.join(fresh, 'src', name)])
        await run(process.execPath, ['--input-type=module', '-e', "await import('./src/bot.js'); process.exit(0)"], { cwd: fresh, timeout: 60_000 })

        rmSync(previous, { recursive: true, force: true })
        mkdirSync(previous)
        for (const part of PARTS) if (existsSync(path.join(root, part))) cpSync(path.join(root, part), path.join(previous, part), { recursive: true })
        writeFileSync(path.join(previous, 'version'), current())
        // From here on the launcher undoes everything if this is cut short.
        writeFileSync(file('update-pending'), JSON.stringify({ title, notes: notes.slice(0, 6) }))
        for (const part of PARTS) {
          rmSync(path.join(root, part), { recursive: true, force: true })
          renameSync(path.join(fresh, part), path.join(root, part))
        }
        writeFileSync(file('version'), sha)
      } finally {
        rmSync(fresh, { recursive: true, force: true })
      }
    },
    /** Called once connected. Tells how the last update went as { worked, title, notes }, or null when there was none. */
    outcome() {
      for (const [name, worked] of [['update-pending', true], ['update-failed', false]]) {
        if (!existsSync(file(name))) continue
        let title = 'the newest version', notes = []
        try {
          const saved = readJson(file(name))
          title = saved.title ?? title
          if (Array.isArray(saved.notes)) notes = saved.notes.filter(line => typeof line === 'string').slice(0, 6)
        } catch { /* The phone went off while this was being written. */ }
        rmSync(file(name))
        return { worked, title, notes }
      }
      return null
    }
  }
}
