import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { laneOf, readCommand } from '../src/commands.js'
import { LINES } from '../src/voice.js'

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')

test('/credits names every font and every site that pictures and sounds come from', () => {
  for (const word of ['credits', 'credit', 'sources']) assert.equal(readCommand(`/${word}`)?.name, 'credits')
  assert.equal(laneOf('credits'), 'quick')
  const plain = LINES.credits.toLowerCase().replace(/[^a-z0-9.]/g, '')
  const fonts = readdirSync(new URL('../fonts', import.meta.url)).filter(file => file.endsWith('.ttf')).map(file => file.replace(/(?:-.*)?\.ttf$/, '').toLowerCase())
  assert.ok(fonts.length >= 5)
  for (const font of fonts) assert.ok(plain.includes(font), font)
  // A new source that nobody credits fails here.
  const sites = ['anime', 'emoji', 'pokedata', 'pokeguess', 'sounds'].flatMap(file => [...read(`src/${file}.js`).matchAll(/https:\/\/([\w.-]+)(\/gh\/[\w-]+|\/PokeAPI)?/g)].map(([, host, owner]) => owner?.split('/').at(-1) ?? host.replace(/^(?:www|api)\./, '')))
  assert.ok(sites.length >= 8)
  for (const site of sites) if (!['pokeapi.co', 'itunes.apple.com'].includes(site)) assert.ok(LINES.credits.includes(site), site)
  // It does use AI to talk, and says so.
  assert.match(LINES.credits, /do use ai/)
})
