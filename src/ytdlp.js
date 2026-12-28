import { execFile } from 'node:child_process'
import { readdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
/** Lets yt-dlp use Node for YouTube's own script. The part it needs for that comes from yt-dlp's GitHub, once, and yt-dlp checks it. */
const WITH_NODE = ['--js-runtimes', 'node', '--remote-components', 'ejs:github']
/** What yt-dlp says when YouTube turned it away. A lookup that is refused only shows as a video without any formats. */
export const REFUSED = /HTTP Error 403|unable to download video data|no video formats|requested format is not available|not a bot|rate-limited/i
/** With less than this left, starting over would only run out of time. */
const MIN_LEFT = 20_000

/**
 * Has yt-dlp save a link into `dir`, which has to be a folder of its own, and returns what it printed.
 * On its own yt-dlp is quick, but YouTube stops about one in three of those links after the first megabyte and refuses the rest.
 * Links made with Node don't have that limit. They take some seconds longer, so only a refused one goes that way.
 */
export async function save(dir, args, { timeout, exec = run, ...options }) {
  const until = Date.now() + timeout
  const go = extra => exec('yt-dlp', ['--ignore-config', '--no-warnings', '--quiet', ...extra, ...args], { ...options, timeout: until - Date.now() })
  try {
    return await go([])
  } catch (error) {
    if (!REFUSED.test(error.stderr ?? '') || until - Date.now() < MIN_LEFT) throw error
    console.error('yt-dlp: that link was refused, trying again with Node.')
    // Half a file from the first try would be taken for the start of this one.
    for (const name of await readdir(dir)) await rm(path.join(dir, name), { recursive: true, force: true })
    return go(WITH_NODE)
  }
}
