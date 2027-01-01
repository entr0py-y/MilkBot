/** The owner's page: which groups the bot is on in, how each is set up, and who may use it. Loaded only when it's opened. */
import { el, n, paper, plural } from '/common.js'

const SETTINGS = [
  ['ai', 'AI chat', 'Answers when people talk to it. Commands work either way.'],
  ['everyone', 'Everyone can use it', 'Off means only you and the people on the list.'],
  ['weeb', 'Weeb mode', 'Reacts with anime stickers.'],
  ['welcome', 'Welcome', 'Greets people who join.'],
  ['newyear', 'New Year wishes', 'Says something at midnight.']
]
const LANGUAGES = [['english', 'English'], ['hinglish', 'Hinglish']]
const RESEND_MS = 31_000, GIVE_UP_MS = 55_000

/** Only for this tab, and gone when it's closed. */
const kept = { get: () => { try { return sessionStorage.getItem('milk:mod') } catch { return null } }, set: value => { try { value ? sessionStorage.setItem('milk:mod', value) : sessionStorage.removeItem('milk:mod') } catch { /* Then only until the next reload. */ } } }
let session = kept.get(), ticket = '', root = null, data = null, run = 0
const page = document.querySelector('main')
const wait = ms => new Promise(resolve => { setTimeout(resolve, ms) })

class Problem extends Error {}
async function send(body) {
  let response, said
  try {
    response = await fetch('/api/mod', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    said = await response.json()
  } catch { throw new Problem("Can't reach the page server. Check your internet and try again.") }
  if (response.ok) return said
  if (said.signedOut) signedOut(said.error)
  throw new Problem(said.error ?? "That didn't work. Try again.")
}
/** Asks the bot for something and waits for its answer. It lives on a phone and looks every few seconds. */
async function ask(what, about = {}, first = 1000) {
  const { id, ...more } = await send({ ...about, do: what, ...(session && { session }) })
  if (more.ticket) ticket = more.ticket
  for (const began = Date.now(); Date.now() - began < GIVE_UP_MS;) {
    await wait(Date.now() - began < first ? first : Date.now() - began < 15_000 ? 1000 : 2000)
    const { reply } = await send({ do: 'reply', id })
    if (!reply) continue
    if (reply.ok) return reply
    if (reply.signedOut) signedOut(reply.error)
    throw new Problem(reply.error)
  }
  throw new Problem("The bot didn't answer. It may be offline, or it needs /update first.")
}

const button = (text, className, act) => { const node = el('button', { type: 'button', className, textContent: text }); node.onclick = act; return node }
/** A line that says how something went, also to a screen reader. */
function line() {
  const node = el('p', { className: 'said' })
  node.setAttribute('role', 'status')
  return Object.assign(node, { say(text, isBad = false) { node.textContent = text; node.classList.toggle('bad', isBad) } })
}
/** Something that can't be taken back by pressing it again asks once more, in its own place. */
function twice(text, sure, act) {
  const box = el('span', { className: 'twice' })
  const first = button(text, 'quiet', () => { const no = button('Keep', 'quiet', () => { box.replaceChildren(first); first.focus() }); box.replaceChildren(button(sure, 'quiet bad', () => act(box)), no); no.focus() })
  box.append(first)
  return Object.assign(box, { reset: () => box.replaceChildren(first) })
}
/** Runs something with its button busy, and says what went wrong. */
async function doing(button, said, text, work) {
  if (button.disabled) return
  const before = button.textContent
  button.disabled = true; button.textContent = text; said.say('')
  try { await work() } catch (error) { if (!(error instanceof Problem)) console.error(error); said.say(error instanceof Problem ? error.message : "That didn't work. Try again.", true) } finally { button.disabled = false; button.textContent = before }
}

function show(...nodes) {
  if (!root) { root = el('main', { className: 'mod' }); page.after(root) }
  page.hidden = true; root.hidden = false
  document.title = 'MilkBot, mod page'
  root.replaceChildren(...nodes)
}
function close() { run++; root.hidden = true; page.hidden = false; document.title = 'MilkBot leaderboards'; scrollTo(0, 0) }
function signedOut(why) { session = null; data = null; kept.set(null); if (root && !root.hidden) signIn(why) }
function title(name, rest) {
  const label = el('span')
  paper(label, name)
  return el('h1', {}, label, ` ${rest}`)
}
const bar = (...buttons) => el('div', { className: 'bar' }, ...buttons)

/** Asks for a code right away, unless `why` says somebody was just signed out. */
function signIn(why = '') {
  const own = ++run, said = line(), input = el('input', { id: 'code', name: 'code', inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 6, pattern: '[0-9]{6}', required: true })
  const enter = el('button', { className: 'loud', textContent: 'Sign in' }), again = button('Send a code', 'quiet', () => sendCode())
  const form = el('form', { className: 'code', noValidate: true }, el('label', { htmlFor: 'code', textContent: 'Code from WhatsApp' }), el('div', { className: 'row' }, input, enter), said, again)
  async function sendCode() {
    ticket = ''
    again.hidden = true; input.value = ''
    said.say('Asking the bot to send a code. This can take up to 20 seconds.')
    try {
      await ask('code')
      if (own !== run) return
      said.say('Sent to the owner on WhatsApp. It works for 5 minutes.')
      await wait(RESEND_MS)
    } catch (error) {
      if (own !== run) return
      said.say(error.message, true)
    }
    again.textContent = 'Send a new code'; again.hidden = false
  }
  const submit = () => doing(enter, said, 'Checking', async () => {
    const code = input.value.replace(/\D/g, '')
    if (!ticket) throw new Problem('Ask for a code first.')
    if (code.length !== 6) throw new Problem('The code has 6 digits.')
    const reply = await ask('login', { ticket, code })
    if (own !== run) return
    session = reply.session; kept.set(session)
    await desk()
  })
  form.onsubmit = event => { event.preventDefault(); submit() }
  // Pasted from WhatsApp, it may come with spaces.
  input.oninput = () => { const digits = input.value.replace(/\D/g, '').slice(0, 6); if (input.value !== digits) input.value = digits; if (digits.length === 6 && ticket) submit() }
  show(bar(button('Leaderboards', 'quiet', close)), title('Moderators', 'only'), form)
  input.focus()
  if (why) said.say(why, true)
  else sendCode()
}

const peopleIn = count => count === null || count === undefined ? '' : `${n(count)} ${plural(count, 'person', 'people')}`
const about = group => group.isGone ? "The bot isn't in it anymore" : [peopleIn(group.people), group.language === 'hinglish' ? 'Hinglish' : 'English', group.everyone ? 'everyone' : 'people on the list', group.ai ? '' : 'AI off'].filter(Boolean).join(' · ')

function groupItem(group) {
  const said = line(), small = el('small', { textContent: about(group) })
  /** Shows it changed at once, and back again when the bot says no. */
  async function change(name, value, undo, busy) {
    busy.classList.add('busy'); said.say('')
    try { Object.assign(group, (await ask('mode', { jid: group.jid, name, value })).group); small.textContent = about(group) } catch (error) { undo(); said.say(error.message, true) } finally { busy.classList.remove('busy') }
  }
  const languages = el('fieldset', { className: 'pick' }, el('legend', { textContent: 'Language' }), el('span', {}, ...LANGUAGES.map(([value, label]) => {
    const input = el('input', { type: 'radio', name: `language ${group.jid}`, value, checked: group.language === value })
    input.onchange = () => change('language', value, () => { for (const other of languages.querySelectorAll('input')) other.checked = other.value === group.language }, languages)
    return el('label', {}, input, el('span', { textContent: label }))
  })))
  const switches = SETTINGS.map(([name, label, hint]) => {
    const input = el('input', { type: 'checkbox', checked: group[name] })
    input.setAttribute('role', 'switch')
    const row = el('label', { className: 'switch' }, el('span', {}, el('b', { textContent: label }), el('small', { textContent: hint })), input)
    input.onchange = () => change(name, input.checked ? 'on' : 'off', () => { input.checked = group[name] }, row)
    return row
  })
  const off = twice('Unregister this group', 'Unregister and reset its settings', box => doing(box.firstElementChild, said, 'Unregistering', async () => {
    const { other } = await ask('off', { jid: group.jid })
    data.groups = data.groups.filter(({ jid }) => jid !== group.jid)
    if (other) data.others.push(other)
    drawGroups(`${group.name} is unregistered.`)
  }))
  const node = el('details', {}, el('summary', {}, el('span', { className: 'who' }, el('b', { textContent: group.name || 'A group without a name' }), small)), el('div', { className: 'settings' }, languages, ...switches, said, off))
  return el('li', {}, node)
}

/** Whether the bot introduces itself in a group that's turned on. */
function greeting(id) {
  const input = el('input', { type: 'checkbox', id, checked: true })
  return { input, label: el('label', { className: 'tick', htmlFor: id }, input, 'Say hello in the group') }
}

let groupsBox, peopleBox
function drawGroups(news = '') {
  const said = line(), hello = greeting('hello-on')
  said.say(news)
  const others = data.others.map(group => {
    const on = button('Register', 'quiet', () => doing(on, said, 'Registering', async () => {
      const reply = await ask('on', { jid: group.jid, hello: hello.input.checked })
      added(reply.group)
      drawGroups(`${group.name} is registered.`)
    }))
    on.setAttribute('aria-label', `Register ${group.name}`)
    return el('li', { className: 'plain' }, el('span', { className: 'who' }, el('b', { textContent: group.name || 'A group without a name' }), el('small', { textContent: peopleIn(group.people) })), on)
  })
  const open = new Set([...groupsBox.querySelectorAll('details[open] summary b')].map(({ textContent }) => textContent))
  groupsBox.replaceChildren(
    el('h2', {}, 'Registered groups ', el('span', { className: 'aside', textContent: n(data.groups.length) })), said,
    data.groups.length ? el('ul', { className: 'rows' }, ...data.groups.map(groupItem)) : el('p', { className: 'muted', textContent: 'None yet. Register one below, or join one with its link.' }),
    ...(others.length ? [el('h2', { className: 'later' }, 'In these, but not registered ', el('span', { className: 'aside', textContent: n(others.length) })), hello.label, el('ul', { className: 'rows' }, ...others)] : [])
  )
  for (const node of groupsBox.querySelectorAll('details')) if (open.has(node.querySelector('b').textContent)) node.open = true
}
/** Puts a group with the registered ones. */
function added(group) {
  data.others = data.others.filter(({ jid }) => jid !== group.jid)
  data.groups = [...data.groups.filter(({ jid }) => jid !== group.jid), group]
}

function drawJoin() {
  const said = line(), hello = greeting('hello-join'), input = el('input', { id: 'link', type: 'url', placeholder: 'https://chat.whatsapp.com/…', autocomplete: 'off', required: true }), join = el('button', { className: 'loud', textContent: 'Join' })
  const form = el('form', { noValidate: true }, el('label', { htmlFor: 'link', textContent: 'Group link' }), el('div', { className: 'row' }, input, join), hello.label, said)
  form.onsubmit = event => {
    event.preventDefault()
    doing(join, said, 'Joining', async () => {
      if (!input.value.trim()) throw new Problem('Paste the link of the group first.')
      const { group, waiting, wasIn } = await ask('join', { link: input.value.trim().slice(0, 300), hello: hello.input.checked })
      input.value = ''
      if (waiting !== undefined) return said.say(`Asked to join ${waiting || 'the group'}. Once an admin there says yes, it shows up under the groups that aren't registered.`)
      added(group); drawGroups()
      said.say(wasIn ? `It was already in ${group.name}. It's registered.` : `Joined ${group.name} and registered it.`)
    })
  }
  return el('section', {}, el('h2', { textContent: 'Join a group' }), form)
}

function drawPeople() {
  const said = line(), number = el('input', { id: 'number', type: 'tel', placeholder: '91 98765 43210', autocomplete: 'off', required: true }), add = el('button', { className: 'loud', textContent: 'Add' })
  const list = el('ul', { className: 'rows' }), count = el('span', { className: 'aside' }), find = el('input', { type: 'search', placeholder: 'Find a name or number' })
  find.setAttribute('aria-label', 'Find someone on the list')
  const nameOf = ({ name, number }) => name || number || 'Hidden number'
  function draw() {
    const wanted = find.value.trim().toLowerCase(), digits = wanted.replace(/\D/g, '')
    const shown = data.people.filter(({ name, number }) => !wanted || name.toLowerCase().includes(wanted) || (digits && number.includes(digits)))
    count.textContent = n(data.people.length)
    find.hidden = data.people.length < 10
    list.replaceChildren(...(shown.length ? shown.map(person => {
      const off = twice('Remove', 'Yes, remove', box => doing(box.firstElementChild, said, 'Removing', async () => {
        await ask('removePerson', { key: person.key })
        data.people = data.people.filter(({ key }) => key !== person.key)
        draw(); said.say(`${nameOf(person)} is off the list.`)
      }))
      off.firstElementChild.setAttribute('aria-label', `Remove ${nameOf(person)}`)
      return el('li', { className: 'plain' }, el('span', { className: 'who' }, el('b', { textContent: nameOf(person) }), person.name ? el('small', { textContent: person.number || 'hidden number' }) : null), off)
    }) : [el('li', { className: 'plain muted', textContent: data.people.length ? 'Nobody like that on the list.' : 'Nobody yet. You can always use the bot yourself.' })]))
  }
  find.oninput = draw
  const form = el('form', { noValidate: true }, el('label', { htmlFor: 'number', textContent: 'Number with country code' }), el('div', { className: 'row' }, number, add), said)
  form.onsubmit = event => {
    event.preventDefault()
    doing(add, said, 'Adding', async () => {
      const { person, had } = await ask('addPerson', { number: number.value.slice(0, 40) })
      number.value = ''
      data.people = [person, ...data.people.filter(({ key }) => key !== person.key)]
      draw(); said.say(had ? `${nameOf(person)} was already on the list.` : `${nameOf(person)} can use the bot now.`)
    })
  }
  peopleBox.replaceChildren(el('h2', {}, 'People on the list ', count), form, find, list)
  draw()
}

/** How full the bot is, in words: from this much on, what it's called, and how it looks. */
const LEVELS = [[75, 'Overloaded, everything is slow', 'bad'], [45, 'Busy, some answers are slow', 'warn'], [0, 'Running smoothly', 'ok']]
const CAUSES = {
  waiting: 'People are waiting in line for an answer.', answers: 'Answers take long. The AI or the internet may be slow.',
  processing: 'The phone is working as hard as it can.', sending: "It's sending so much that it holds back, so WhatsApp doesn't ban it."
}
const LOAD_MS = 15_000, LEFT_MS = 10 * 60_000
let touchedAt = Date.now()
for (const kind of ['pointerdown', 'keydown']) addEventListener(kind, () => { touchedAt = Date.now() }, { passive: true })

/** The meter of how loaded the bot is. It looks again every 15 seconds while someone is there, since each look costs the free database a little. */
function meter(own, first) {
  const word = el('b'), share = el('span', { className: 'aside' }), fill = el('span'), track = el('div', { className: 'track' }, fill), why = el('p'), more = el('p', { className: 'muted' })
  const again = button('Refresh', 'quiet', () => look())
  /** Which look is the newest. One that was started by hand takes the place of the one that was waiting. */
  let round = 0, isLooking = false
  const node = el('section', { className: 'load' }, el('h2', { textContent: 'Bot load' }), el('p', { className: 'level' }, word, share), track, why, more, again)
  track.setAttribute('role', 'meter'); track.setAttribute('aria-label', 'Bot load')
  function draw({ level, cause, waiting, answerMs, processing, sending }) {
    const [, name, look] = LEVELS.find(([from]) => level >= from)
    node.className = `load ${look}`; track.hidden = false
    word.textContent = name; share.textContent = `${level}%`
    fill.style.transform = `scaleX(${level / 100})`
    for (const [key, value] of Object.entries({ valuemin: 0, valuemax: 100, valuenow: level, valuetext: `${level}%, ${name}` })) track.setAttribute(`aria-${key}`, value)
    why.textContent = look === 'ok' ? '' : CAUSES[cause] ?? ''
    more.textContent = [waiting ? `${n(waiting)} waiting` : 'Nobody waiting', answerMs === null ? 'no answers in the last 2 min' : `answers take ${answerMs < 1000 ? 'under 1' : Math.round(answerMs / 1000)} s`, `processing ${processing}%`, `sending at ${sending}% of its limit`].join(' · ')
  }
  /** What's shown is from before, or there's nothing to show. */
  function stale(text) { node.className = 'load stale'; word.textContent = text; share.textContent = ''; why.textContent = ''; more.textContent = '' }
  /** Marked and not disabled while it looks, so the keyboard stays on it. */
  function busy(is) { isLooking = is; again.textContent = is ? 'Refreshing' : 'Refresh'; again.setAttribute('aria-disabled', String(is)) }
  async function look() {
    if (isLooking) return
    round++; busy(true)
    try {
      const { load } = await ask('load', {}, 3000)
      if (own !== run) return
      if (load) draw(load)
    } catch (error) { if (own === run && session) stale(error.message); return } finally { busy(false) }
    next()
  }
  async function next() {
    const mine = round
    await wait(LOAD_MS)
    while (own === run && mine === round && document.hidden) await wait(2000)
    if (own !== run || mine !== round || !session) return
    if (Date.now() - touchedAt > LEFT_MS) return stale('Paused, as nobody was here for 10 minutes')
    look()
  }
  if (first) { draw(first); next() } else { stale('Send /update to the bot to see this'); track.hidden = true }
  return node
}

/** The page itself, with everything on it fresh from the bot. */
async function desk() {
  const own = ++run, said = line(), out = button('Sign out', 'quiet', () => { ask('logout').catch(() => {}); session = null; data = null; kept.set(null); close() })
  const again = button('Try again', 'quiet', () => desk())
  show(bar(button('Leaderboards', 'quiet', close), out), title('Mod page', ''), said)
  said.say('Getting the groups from the bot.')
  try { data = await ask('list') } catch (error) { if (own === run && session) { said.say(error.message, true); root.append(again) } return }
  if (own !== run) return
  groupsBox = el('section'); peopleBox = el('section')
  said.replaceWith(meter(own, data.load), el('div', { className: 'split' }, groupsBox, el('div', { className: 'side' }, drawJoin(), peopleBox)))
  drawGroups(); drawPeople()
}

/** With a link from /mod there's no code to type. */
async function follow(link) {
  const own = ++run, said = line()
  show(bar(button('Leaderboards', 'quiet', close)), title('Moderators', 'only'), said)
  said.say('Signing you in. This can take up to 20 seconds.')
  try {
    const reply = await ask('link', { link })
    if (own !== run) return
    session = reply.session; kept.set(session)
    await desk()
  } catch (error) {
    if (own !== run) return
    said.say(error.message, true)
    root.append(button('Use a code instead', 'quiet', () => signIn()))
  }
}
/** Straight in while signed in, otherwise with the link or a code first. */
export function open(link = '') { return session ? desk() : link ? follow(link) : signIn() }
