import { COLOURS, PAPER, pathOf, WIDTHS } from '/ink.js'

const NAMES = ['Black', 'Eraser', 'Grey', 'Red', 'Orange', 'Yellow', 'Green', 'Light blue', 'Blue', 'Purple', 'Pink', 'Brown']
const DOTS = [6, 11, 18, 28]
/** How often what's there so far is sent, in case the phone goes away. */
const SAVE_MS = 15_000, AGAIN_MS = 2500, LATE_MS = 8000
/** More than the bot takes. */
const MOST_NUMBERS = 59_000, MOST_STROKES = 1990

const $ = id => document.getElementById(id)
const link = location.hash.slice(1)
/** { i: id, w: words, u: until }. The server checks whether the bot really made it. */
const about = (() => {
  try { return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(link.split('.')[0].replace(/-/g, '+').replace(/_/g, '/')), letter => letter.charCodeAt(0)))) } catch { return null }
})()
const canvas = $('paper'), key = `draw ${about?.i}`

let strokes = [], numbers = 0, cleared = null, pick = null, colour = 0, width = 1, live = null, isOver = false, isDone = false
let skew = 0, isDirty = false, sending = null, savedAt = Date.now()
const left = () => about.u - Date.now() - skew

function warn(text) { $('notice').hidden = !text; if ($('notice').textContent !== text) $('notice').textContent = text }
function keep() { try { sessionStorage.setItem(key, JSON.stringify({ pick, strokes })) } catch { /* Private mode. It's only for a reload. */ } }

// ---- drawing

const drawOne = (pen, { c, w, p }) => { pen.strokeStyle = COLOURS[c]; pen.lineWidth = WIDTHS[w]; pen.stroke(new Path2D(pathOf(p))) }
function paint(target = canvas) {
  const side = Math.round(target.clientWidth * Math.min(3, devicePixelRatio || 1))
  if (!side) return
  if (target.width !== side) { target.width = side; target.height = side }
  const pen = target.getContext('2d')
  pen.setTransform(side / PAPER, 0, 0, side / PAPER, 0, 0)
  pen.fillStyle = '#fff'
  pen.fillRect(0, 0, PAPER, PAPER)
  pen.lineCap = pen.lineJoin = 'round'
  for (const stroke of strokes) drawOne(pen, stroke)
}
let waiting = false
/** At most once per frame, however fast the finger is. */
function repaint() {
  if (waiting) return
  waiting = true
  requestAnimationFrame(() => { waiting = false; paint() })
}
function buttons() {
  const isEmpty = !strokes.length
  $('undo').disabled = isEmpty && !cleared
  $('clear').disabled = isEmpty
  $('done').disabled = isEmpty
}
const spot = event => { const box = canvas.getBoundingClientRect(); return [event.clientX - box.left, event.clientY - box.top].map(at => Math.max(-100, Math.min(PAPER + 100, Math.round(at / box.width * PAPER)))) }
function add(event) {
  for (const each of event.getCoalescedEvents?.() ?? []) point(each)
  point(event)
}
function point(event) {
  const [x, y] = spot(event), { p } = live
  if (Math.hypot(x - p.at(-2), y - p.at(-1)) < 4 || numbers >= MOST_NUMBERS) return
  p.push(x, y)
  numbers += 2
}
canvas.addEventListener('pointerdown', event => {
  if (live || isOver || !event.isPrimary || event.button > 0 || strokes.length >= MOST_STROKES || numbers >= MOST_NUMBERS) return
  event.preventDefault()
  try { canvas.setPointerCapture(event.pointerId) } catch { /* It works without, only not past the edge. */ }
  live = { c: colour, w: width, p: spot(event), id: event.pointerId }
  numbers += 2
  cleared = null
  strokes.push(live)
  repaint()
})
canvas.addEventListener('pointermove', event => { if (event.pointerId === live?.id) { add(event); repaint() } })
function lift(event) {
  if (!live || (event && event.pointerId !== live.id)) return
  delete live.id
  live = null
  isDirty = true
  keep()
  buttons()
  repaint()
}
for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(name, lift)
// Older phones scroll the page with the finger otherwise.
canvas.addEventListener('touchmove', event => event.preventDefault(), { passive: false })

function changed() { numbers = strokes.reduce((sum, { p }) => sum + p.length, 0); isDirty = true; keep(); buttons(); repaint() }
$('undo').addEventListener('click', () => { if (live) return; if (cleared) { strokes = cleared; cleared = null } else strokes.pop(); changed() })
$('clear').addEventListener('click', () => { if (live) return; cleared = strokes; strokes = []; changed() })
addEventListener('keydown', event => { if ((event.ctrlKey || event.metaKey) && event.key === 'z' && !$('studio').hidden) { event.preventDefault(); $('undo').click() } })
new ResizeObserver(() => paint()).observe(canvas)

/** A row of choices with one picked: arrow keys go through them, like in any other group of these. */
function choices(node, list, chosen, choose) {
  const all = list.map(({ name, mark, isEraser }, at) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.setAttribute('role', 'radio')
    button.setAttribute('aria-label', name)
    button.title = name
    if (isEraser) button.className = 'eraser'
    button.append(mark)
    button.addEventListener('click', () => set(at))
    return button
  })
  function set(at, isMoved = false) {
    all.forEach((button, each) => { button.setAttribute('aria-checked', String(each === at)); button.tabIndex = each === at ? 0 : -1 })
    if (isMoved) all[at].focus()
    choose(at)
  }
  node.addEventListener('keydown', event => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
    if (!step) return
    event.preventDefault()
    set((all.indexOf(document.activeElement) + step + all.length) % all.length, true)
  })
  node.replaceChildren(...all)
  set(chosen)
}
const dot = style => Object.assign(document.createElement('i'), { style })

// ---- sending

async function send(body, keepalive = false) {
  const text = JSON.stringify({ link, ...body })
  // Only small ones may still go out while the page is closed.
  const response = await fetch('/api/draw', { method: 'POST', headers: { 'content-type': 'application/json' }, body: text, keepalive: keepalive && text.length < 60_000, signal: keepalive ? undefined : AbortSignal.timeout(8000) })
  const answer = await response.json().catch(() => ({}))
  if (answer.now) skew = answer.now - Date.now()
  return { status: response.status, ok: response.ok }
}
/** Sends what's there. One after the other, so an old one never lands on top of a newer one. */
async function save(done = false, keepalive = false) {
  if (pick === null) return { ok: true }
  while (sending) await sending.catch(() => null)
  isDirty = false
  savedAt = Date.now()
  sending = send({ strokes: strokes.map(({ c, w, p }) => ({ c, w, p })), pick, done }, keepalive)
  try {
    const answer = await sending
    if (!answer.ok) isDirty = true
    return answer
  } catch { isDirty = true; return { ok: false, status: 0 } } finally { sending = null }
}

/** Nothing more to draw: the time is up, or they said so. */
async function finish(done) {
  if (isOver) return
  isOver = true
  lift()
  $('done').disabled = true
  if (!strokes.length) return end('Time ran out', 'Nothing was drawn, so your turn is skipped. You can still guess in the group.')
  $('done').textContent = 'Sending'
  for (;;) {
    const { ok, status } = await save(done)
    if (ok) return end(done ? 'Your drawing is in' : "Time's up", 'Go back to WhatsApp. The drawings come into the group one by one, and you can guess all the others.')
    if (status === 410 || left() < -LATE_MS) return end("It didn't arrive in time", 'The bot takes the last version it got. Go back to WhatsApp and see.')
    if (status === 400) return end("That didn't work", "The bot couldn't read this drawing. You can still guess in the group.")
    warn('No connection. Your drawing is still here, trying again.')
    await new Promise(resolve => setTimeout(resolve, AGAIN_MS))
  }
}
function end(title, text) {
  isOver = isDone = true
  warn('')
  $('title').className = ''
  $('title').textContent = title
  $('after').textContent = text
  for (const id of ['pick', 'studio', 'time', 'done']) $(id).hidden = true
  $('end').hidden = false
  $('copy').hidden = !strokes.length
  if (strokes.length) paint($('copy'))
}

// ---- the page

function start(at) {
  pick = at
  keep()
  $('title').replaceChildren(Object.assign(document.createElement('span'), { className: 'paper', textContent: about.w[at] }))
  $('pick').hidden = true
  $('studio').hidden = $('done').hidden = false
  buttons()
  paint()
}
function tick() {
  if (isOver) return
  const seconds = Math.max(0, Math.ceil(left() / 1000))
  $('time').textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
  $('time').classList.toggle('soon', seconds <= 15)
  if (left() <= 0) return finish(false)
  if (isDirty && !live && !sending && Date.now() - savedAt > SAVE_MS) save()
}

async function begin() {
  if (!about || !Array.isArray(about.w) || !about.i) return end("This link doesn't work", 'Links to draw come from MilkBot. Type `/draw` in the group to start a game.'.replace(/`/g, ''))
  try {
    const { status } = await send({})
    if (status === 400) return end("This link doesn't work", 'Links to draw come from MilkBot. Type /draw in the group to start a game.')
    if (status === 410) return end('This one is over', 'The time for this drawing is up. Type /draw in the group for a new game.')
  } catch { warn("Can't reach the server right now. You can start, it's sent as soon as it works.") }
  if (left() <= 0) return end('This one is over', 'The time for this drawing is up. Type /draw in the group for a new game.')
  choices($('colours'), COLOURS.map((colour, at) => ({ name: NAMES[at], isEraser: at === 1, mark: dot(at === 1 ? '' : `background:${colour}`) })), 0, at => { colour = at })
  choices($('sizes'), DOTS.map((size, at) => ({ name: ['Thin', 'Normal', 'Thick', 'Very thick'][at], mark: dot(`width:${size}px;height:${size}px`) })), 1, at => { width = at })
  $('words').replaceChildren(...about.w.map((word, at) => { const button = Object.assign(document.createElement('button'), { type: 'button', textContent: word }); button.addEventListener('click', () => start(at)); return button }))
  $('done').addEventListener('click', () => finish(true))
  try {
    const had = JSON.parse(sessionStorage.getItem(key))
    if (had && about.w[had.pick]) { strokes = had.strokes; start(had.pick); changed() }
  } catch { /* Nothing kept, so it starts fresh. */ }
  if (pick === null) $('pick').hidden = false
  tick()
  setInterval(tick, 250)
}
// Someone who switches back to WhatsApp may never come back here.
document.addEventListener('visibilitychange', () => { if (document.hidden && !isOver && isDirty) { lift(); save(false, true) } })
begin()
