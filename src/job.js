import { randomInt } from 'node:crypto'
import { dayOf } from './activity.js'
import { duration } from './afk.js'
import { SCRAMBLES } from './content.js'
import { scrambled } from './scramble.js'
import { simple } from './things.js'
import { LINES } from './voice.js'

/** Someone can take a job this often, and has this long to do it. */
export const JOB_EVERY = 5 * 60_000, JOB_MS = 2 * 60_000
/** How many jobs pay someone in a day. Every 5 minutes all day long would be far more coins than everything else together. */
export const JOBS_A_DAY = 20
/** What an easy, a normal and a hard one pay. */
export const PAY = [250, 350, 500]
const TRIES = 300

const WORDS = Object.entries(SCRAMBLES).flatMap(([topic, words]) => words.trim().split(/\s+/).map(word => ({ word, topic })))
const between = (from, to) => WORDS.filter(({ word }) => word.length >= from && word.length <= to)
const spaced = letters => letters.toUpperCase().split('').join(' ')
const letters = word => [...word].sort().join('')

/** Made up people, so nobody in the group is ever the thief. */
const NAMES = ['Noodle', 'Pickles', 'Waffles', 'Bonkers', 'Wobbles', 'Nugget', 'Goober', 'Doofus', 'Turnip', 'Blorbo', 'Snorty', 'Bumbles']
const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']
const STOLEN = ['the last samosa', 'the wifi router', 'a whole cheese wheel', 'the office chair', 'the tv remote', 'the birthday cake', "the boss's slippers", 'the biryani']
const MENU = [['chai', 15], ['samosa', 20], ['vada pav', 25], ['lassi', 40], ['dosa', 60], ['momos', 50], ['coffee', 30], ['kulfi', 35]]
const FRUIT = ['🍎', '🍌', '🍇', '🍓', '🥝', '🍑', '🍉']
const LOOKALIKES = [['🐟', '🐠'], ['😀', '😃'], ['🌕', '🌝'], ['🍏', '🍐'], ['🐑', '🐏'], ['🔒', '🔓'], ['📦', '📫']]
/** Nothing is in two of these, and nothing could be. */
const GROUPS = {
  fruit: 'apple banana mango grapes papaya guava lychee', vegetables: 'carrot potato onion spinach cabbage cauliflower radish', 'wild animals': 'tiger lion elephant giraffe zebra bear wolf',
  birds: 'parrot sparrow peacock eagle crow pigeon owl', vehicles: 'car truck bus scooter bicycle train tractor', 'body parts': 'elbow knee shoulder ankle wrist nose chin', clothes: 'shirt jeans jacket socks scarf hoodie skirt',
  instruments: 'guitar piano violin flute tabla trumpet sitar', furniture: 'table sofa chair wardrobe bookshelf bed desk', sports: 'cricket football tennis hockey badminton kabaddi volleyball', weather: 'rain snow thunder fog hail storm drizzle', planets: 'mars venus jupiter saturn neptune uranus earth'
}
const RIDDLES = [
  ['what has keys but opens no locks?', 'piano', 'keyboard'], ['what gets wetter the more it dries?', 'towel'], ['what has hands but can\'t clap?', 'clock', 'watch'], ['what has a neck but no head?', 'bottle', 'shirt'],
  ['what has to be broken before you can use it?', 'egg', 'coconut'], ['what goes up but never comes down?', 'age'], ['what has one eye but can\'t see?', 'needle'], ['what has teeth but can\'t bite?', 'comb', 'zipper', 'zip', 'saw'],
  ['what gets bigger the more you take away from it?', 'hole', 'pit'], ['what belongs to you, but others use it more?', 'name'], ['what can you catch but never throw?', 'cold', 'cough', 'flu', 'fever'], ['what has words but never speaks?', 'book'],
  ['what follows you all day and leaves when it gets dark?', 'shadow'], ['what runs but never walks?', 'water', 'river', 'nose', 'tap'], ['what has ears but can\'t hear?', 'corn'], ['what is full of holes but still holds water?', 'sponge'],
  ['what can you break without touching it?', 'promise', 'silence', 'trust', 'heart', 'record'], ['what has cities, but no houses, and rivers, but no water?', 'map', 'atlas', 'globe'], ['what goes up and down but doesn\'t move?', 'stairs', 'staircase', 'temperature', 'road'], ['the more of this there is, the less you see. what is it?', 'darkness', 'dark', 'fog', 'smoke'],
  ['what has four legs but can\'t walk?', 'table', 'chair', 'bed'], ['what has a thumb and four fingers but isn\'t alive?', 'glove', 'mitten'], ['what building has the most stories?', 'library'], ['what do you buy to eat but never eat?', 'plate', 'spoon', 'fork', 'cutlery', 'bowl'],
  ['what flies without wings?', 'time', 'cloud', 'kite', 'rocket'], ['what cries without eyes?', 'cloud', 'sky'], ['what is so fragile that saying its name breaks it?', 'silence'], ['what travels the world but stays in one corner?', 'stamp'],
  ['what is black when it\'s clean and white when it\'s dirty?', 'blackboard', 'chalkboard', 'board', 'slate'], ['what has a bed but never sleeps, and a mouth but never eats?', 'river'], ['i have a tail and a head but no body. what am i?', 'coin'],
  ['what gets shorter the longer it lives?', 'candle', 'incense', 'agarbatti'], ['what has many leaves but isn\'t a plant?', 'book', 'notebook'], ['what kind of room has no doors or windows?', 'mushroom'],
  ['what month has 28 days?', 'all', 'every', 'every month', 'all of them'], ['what starts with a t, ends with a t and is full of tea?', 'teapot'], ['what invention lets you look right through a wall?', 'window'], ['what comes once in a minute, twice in a moment and never in a year?', 'm', 'letter m']
]

/** Ways of answering. `isTry` is whether a text is an answer at all, because people also just talk, and `tries` is how many wrong ones are allowed before it's over. Without it, until the time is up. */
const read = text => Number(/^\s*=?\s*(\d{1,6})\s*[.!]?\s*$/.exec(text.replace(/(?<=\d),(?=\d{3})/g, ''))?.[1] ?? NaN)
const number = answer => ({ answer: String(answer), isTry: text => !Number.isNaN(read(text)), isRight: text => read(text) === answer, tries: 2 })
/** One of a few words that are all in the question, so there's only one try. */
const choice = (answer, options) => {
  const said = text => simple(text.replace(/^\s*(?:it was|i think|maybe)\s+/i, ''))
  return { answer, isTry: text => options.some(option => simple(option) === said(text)), isRight: text => said(text) === simple(answer), tries: 1 }
}
/** Several words are someone talking. */
const word = (answer, isTry, all = [answer]) => ({ answer, isTry: text => /^\s*[a-z]+\s*[.!?]*\s*$/i.test(text) && isTry(simple(text)), isRight: text => all.includes(simple(text)), tries: Infinity })

/** Everything a job can be. Each one makes { task, level, answer, isTry, isRight, tries }, where `level` says what it pays. */
export function kinds(random = randomInt) {
  const from = (low, high) => low + random(high - low + 1), one = list => list[random(list.length)]
  const some = (list, count) => { const left = [...list]; return Array.from({ length: count }, () => left.splice(random(left.length), 1)[0]) }
  return {
    scramble() {
      const { word: right, topic } = one(between(5, 7)), same = between(5, 7).filter(other => letters(other.word) === letters(right)).map(each => each.word)
      return { task: LINES.jobScramble(spaced(scrambled(right, random)), topic), level: 1, ...word(right, said => letters(said) === letters(right), same) }
    },
    vowels() {
      const shape = text => text.replace(/[aeiou]/g, '_'), { word: right, topic } = one(between(6, 9).filter(each => /(?:[aeiou].*){2}/.test(each.word)))
      return { task: LINES.jobVowels(spaced(shape(right)), topic), level: 1, ...word(right, said => said.length === right.length, WORDS.map(each => each.word).filter(other => shape(other) === shape(right))) }
    },
    code() {
      const { word: right } = one(between(4, 6).filter(each => !each.word.includes('z')))
      return { task: LINES.jobCode(spaced([...right].map(letter => String.fromCharCode(letter.charCodeAt(0) + 1)).join(''))), level: 2, ...word(right, said => said.length === right.length) }
    },
    mirror() {
      const { word: right } = one(between(7, 12))
      return { task: LINES.jobMirror([...right].reverse().join('').toUpperCase()), level: 0, ...word(right, said => said.length === right.length) }
    },
    riddle() {
      const [question, ...answers] = one(RIDDLES), all = answers.flatMap(each => [simple(each), `${simple(each)}s`])
      // One word, or a right one. Anything longer is someone talking.
      return { task: LINES.jobRiddle(question), level: 1, answer: answers[0], isTry: text => all.includes(simple(text)) || /^\s*[a-z]{3,}\s*[?.!]*\s*$/i.test(text), isRight: text => all.includes(simple(text)), tries: Infinity }
    },
    liar() {
      for (let at = 0; at < TRIES; at++) {
        const names = some(NAMES, from(3, 4)), honest = random(2) ? 1 : names.length - 1
        const said = names.map(name => {
          const others = names.filter(other => other !== name), [who, or] = some(others, 2)
          return [
            { says: "it wasn't me", isTrue: thief => thief !== name }, { says: `it was ${who}`, isTrue: thief => thief === who },
            { says: `${who} didn't do it`, isTrue: thief => thief !== who }, { says: `it was ${who} or ${or}`, isTrue: thief => thief === who || thief === or }
          ][random(4)]
        })
        // Only one of them fits what's known, or there would be nothing to work out.
        const fits = names.filter(thief => said.filter(({ isTrue }) => isTrue(thief)).length === honest)
        if (fits.length === 1) return { task: LINES.jobLiar({ stolen: one(STOLEN), lines: names.map((name, i) => ({ name, says: said[i].says })), isOneHonest: honest === 1 }), level: 2, ...choice(fits[0], names) }
      }
      const [a, b, c] = NAMES
      return { task: LINES.jobLiar({ stolen: STOLEN[0], lines: [{ name: a, says: "it wasn't me" }, { name: b, says: "it wasn't me" }, { name: c, says: `it was ${a}` }], isOneHonest: true }), level: 2, ...choice(b, [a, b, c]) }
    },
    witness() {
      const names = some(NAMES, 4), looks = some(Array.from({ length: 8 }, (_, at) => at), 4).map(at => ({ hat: Boolean(at & 1), glasses: Boolean(at & 2), shirt: at & 4 ? 'red' : 'blue' })), thief = random(4)
      return { task: LINES.jobWitness({ stolen: one(STOLEN), suspects: names.map((name, i) => ({ name, ...looks[i] })), seen: looks[thief] }), level: 0, ...choice(names[thief], names) }
    },
    queue() {
      const names = some(NAMES, 4), [what, first, last] = one([['taller', 'tallest', 'shortest'], ['older', 'oldest', 'youngest'], ['faster', 'fastest', 'slowest'], ['richer', 'richest', 'poorest']])
      const clues = some([0, 1, 2], 3).map(at => `${names[at]} is ${what} than ${names[at + 1]}`), [ask, answer] = one([[first, names[0]], [last, names[3]], [`second ${first}`, names[1]]])
      return { task: LINES.jobQueue(clues, ask), level: 1, ...choice(answer, names) }
    },
    odd() {
      const [many, other] = some(Object.keys(GROUPS), 2), answer = one(GROUPS[other].split(' ')), words = some([...some(GROUPS[many].split(' '), 4), answer], 5)
      return { task: LINES.jobOdd(words), level: 0, ...choice(answer, words) }
    },
    change() {
      const bill = from(23, 479), paid = bill < 100 && random(2) ? 100 : 500
      return { task: LINES.jobChange(bill, paid), level: 0, ...number(paid - bill) }
    },
    order() {
      const items = some(MENU, 3).map(([name, price]) => ({ name, price, count: from(2, 6) }))
      return { task: LINES.jobOrder(items), level: 1, ...number(items.reduce((sum, { price, count }) => sum + price * count, 0)) }
    },
    series() {
      const start = from(2, 12), step = from(3, 9), makes = [
        at => start + step * at, at => start * 2 ** at, at => (at + step) ** 2, at => start + at * (at + 1) / 2 * (step - 1), at => 200 + start - step * at,
        at => { let [a, b] = [start, start + step]; for (let i = 0; i < at; i++) [a, b] = [b, a + b]; return a }
      ], make = one(makes)
      return { task: LINES.jobSeries(Array.from({ length: 5 }, (_, at) => make(at))), level: 1, ...number(make(5)) }
    },
    fruit() {
      const [a, b] = some(FRUIT, 2), x = from(2, 12), y = from(2, 12)
      const [ask, answer] = one([[`${a} + ${b} + ${b}`, x + 2 * y], [`${a} × ${b}`, x * y], [`${b} + ${a} × ${a}`, y + x * x]])
      return { task: LINES.jobFruit([`${a} + ${a} = ${2 * x}`, `${a} + ${b} = ${x + y}`], ask), level: 2, ...number(answer) }
    },
    count() {
      const [wanted, other] = some(one(LOOKALIKES), 2), cells = Array.from({ length: 28 }, () => random(5) < 2), left = cells.filter(Boolean).length || cells.push(true) && 1
      const rows = Array.from({ length: Math.ceil(cells.length / 7) }, (_, row) => cells.slice(row * 7, row * 7 + 7).map(is => is ? wanted : other).join(''))
      return { task: LINES.jobCount(wanted, rows), level: 0, ...number(left) }
    },
    bus() {
      const start = from(6 * 60, 20 * 60), takes = from(25, 170), clock = minute => `${Math.floor(minute / 60)}:${String(minute % 60).padStart(2, '0')}`
      return { task: LINES.jobBus(clock(start), clock(start + takes)), level: 1, ...number(takes) }
    },
    calendar() {
      const today = random(7), later = from(8, 40)
      return { task: LINES.jobCalendar(DAYS[today], later), level: 1, ...choice(DAYS[(today + later) % 7], DAYS) }
    }
  }
}

/** A small task for coins, for one person at a time and as often as JOB_EVERY. No AI. The answer is just texted in the group. */
export function createJobs({ coins, announce = () => {}, random = randomInt, now = Date.now, later = setTimeout }) {
  const jobs = new Map(), makers = kinds(random), last = new Map()
  const keyOf = (chat, ids) => [...jobs.keys()].find(key => key.startsWith(`${chat} `) && jobs.get(key).ids.some(id => ids.includes(id)))
  const doneOn = (chat, ids, day) => { const done = coins.get(chat, ids, 'jobs'); return done?.day === day ? done.count : 0 }
  function end(key) {
    const job = jobs.get(key)
    clearTimeout(job.timer)
    jobs.delete(key)
    return job
  }

  return {
    isOn: (chat, ids) => Boolean(keyOf(chat, ids)),
    /** Gives someone a job, or says why not. */
    start(chat, ids, name) {
      const open = jobs.get(keyOf(chat, ids))
      if (open) return LINES.jobStill(open.task)
      const wait = (coins.get(chat, ids, 'jobAt') ?? 0) + JOB_EVERY - now()
      if (doneOn(chat, ids, dayOf(now())) >= JOBS_A_DAY) return LINES.jobEnough(JOBS_A_DAY)
      if (wait > 0) return LINES.jobWait(wait < 60_000 ? `${Math.ceil(wait / 1000)}s` : duration(Math.ceil(wait / 60_000) * 60))
      // Never the same kind twice in a row.
      const person = ids[0], names = Object.keys(makers).filter(kind => kind !== last.get(person)), kind = names[random(names.length)]
      last.set(person, kind)
      coins.set(chat, ids, { jobAt: now() })
      const key = `${chat} ${person}`, job = { ...makers[kind](), chat, ids, name }
      jobs.set(key, job)
      job.timer = later(() => { if (jobs.get(key) === job) { end(key); announce(chat, LINES.jobLate(name, job.answer)) } }, JOB_MS)
      job.timer?.unref?.()
      return LINES.jobStart({ name, task: job.task, pay: PAY[job.level], minutes: JOB_MS / 60_000 })
    },
    /** Whether a message answers someone's own job. */
    isMove: (chat, ids, text) => Boolean(jobs.get(keyOf(chat, ids))?.isTry(text)),
    /** Takes an answer. Returns { text } to say or { emoji } to react with, and null when there's no job. */
    move(chat, ids, text) {
      const key = keyOf(chat, ids), job = jobs.get(key)
      if (!job?.isTry(text)) return null
      if (!job.isRight(text)) {
        if (--job.tries > 0) return { emoji: '❌' }
        end(key)
        return { text: LINES.jobFired(job.answer) }
      }
      end(key)
      const day = dayOf(now()), count = doneOn(chat, ids, day) + 1, pay = PAY[job.level]
      coins.set(chat, ids, { jobs: { day, count } })
      return { text: LINES.jobDone(pay, coins.add(chat, ids, pay, 'job'), JOBS_A_DAY - count) }
    },
    /** Whether someone wants the bot to do their job for them. */
    asksForHelp: (chat, ids, text) => Boolean(keyOf(chat, ids)) && /\b(?:answer|ans|solve|hint|help|job|thief|chor|riddle|unscramble|decode|who (?:did|stole|is)|what (?:is|has|comes)|how (?:many|much))\b/i.test(text)
  }
}
