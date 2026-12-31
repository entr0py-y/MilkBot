// Runs on the owner's computer: tells the chat a /vibecode came from how it's going.
// node scripts/vibe.js <id> eta|say|ask|fail|done "text" [commit]
// With a commit, "done" also makes the bot update itself to it.
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

const { url, token } = JSON.parse(readFileSync(path.join(homedir(), '.config/milkbot/vibe.json'), 'utf8'))
const [id, kind, text, sha = ''] = process.argv.slice(2)
const response = await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ id, kind, text, sha }), signal: AbortSignal.timeout(15_000) })
console.log(response.status, await response.text())
if (!response.ok) process.exitCode = 1
