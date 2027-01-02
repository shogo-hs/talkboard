// The whole loop in a real browser: point → comment → the agent reads it → redraws → the person sees what changed.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright-core'
import { findBrowser, SCREENS } from '../src/look.js'
import { createTalkboard } from '../src/server.js'

const shots = process.env.TALKBOARD_SHOTS
let dir, talkboard, base, browser
const V1 = `<h1>Order flow</h1>
<div class="row"><div class="box" id="api"><strong>Order API</strong>takes orders</div><div class="db" id="db">Orders</div><div class="box" id="board">Board</div></div>
<tb-link from="api" to="db">writes</tb-link>
<div style="height:700px"></div><p>Plain words can be pointed at too.</p>
<svg viewBox="0 0 400 80"><g id="drawn"><rect width="120" height="60" x="4" y="4" fill="#ddd"/><text x="20" y="40">drawn</text></g></svg>
<pre class="mermaid">flowchart LR
  start[Start] --> stop[Stop]</pre>
<script>document.title = 'hacked'; parent.postMessage({ tb: 1, type: 'pick', key: '#evil', label: 'evil' }, '*')</script>
<img src="x" onerror="document.body.innerHTML = 'hacked'">`
const V2 = V1.replace('takes orders', 'takes orders and checks stock').replace('stop[Stop]', 'stop[Finish]')

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'talkboard-e2e-'))
  talkboard = createTalkboard({ dir })
  await new Promise((r) => talkboard.server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${talkboard.server.address().port}`
  browser = await chromium.launch({ executablePath: findBrowser() })
})
after(async () => {
  await browser?.close()
  talkboard.server.close()
  talkboard.server.closeAllConnections()
  rmSync(dir, { recursive: true, force: true })
})

for (const [name, screen] of Object.entries(SCREENS)) test(`the loop on a ${name}`, { timeout: 60000 }, async () => {
  const slug = `loop-${name}`
  talkboard.store.show(slug, { source: V1, title: 'Order flow' })
  const page = await browser.newPage({ ...screen, locale: 'en-US' })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const shot = (n) => shots && page.screenshot({ path: join(shots, `${name}-${n}.png`) })
  await page.goto(`${base}/${slug}`)
  const board = page.frameLocator('iframe')
  await board.locator('html[data-ready]').waitFor({ state: 'attached' })
  await shot('1-open')

  // The board's own scripts never ran.
  assert.equal(await page.getByLabel('Comment', { exact: true }).count(), 0)
  assert.match(await board.locator('h1').innerText(), /Order flow/)

  // Every kind of object can be pointed at.
  const targets = { '#api': 'Order API', '#board': 'Board', '#db': 'Orders', '#drawn': 'drawn', '#stop': 'Stop', '#api>db': 'writes', '~Plain words can be pointed at too.': 'Plain words can be pointed at too.' }
  for (const [key, label] of Object.entries(targets)) {
    await board.locator(`[data-tb="${key}"]`).first().click()
    await page.locator('aside h2', { hasText: label }).waitFor()
    await page.getByRole('button', { name: 'Close' }).click()
  }

  await board.locator('[data-tb="#api"]').click()
  await page.getByLabel('Comment').last().fill('Does it check the stock?')
  await shot('2-write')
  await page.getByRole('button', { name: 'Send later' }).click()
  await page.reload()
  await board.locator('html[data-ready]').waitFor({ state: 'attached' })
  assert.equal(talkboard.store.get(slug).threads.length, 0, 'a kept comment is not sent')
  await board.locator('[data-tb="#db"]').click()
  await page.getByLabel('Comment').last().fill('Which database?')

  const waiting = fetch(`${base}/api/wait?board=${slug}`).then((r) => r.json())
  await page.getByText('Your agent is waiting').waitFor()
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  const { threads } = await waiting
  assert.deepEqual(threads.map((x) => [x.key, x.label, x.messages[0].text]), [['#api', 'Order API', 'Does it check the stock?'], ['#db', 'Orders', 'Which database?']])
  await page.locator('aside').getByText('Read', { exact: false }).first().waitFor()

  const json = (path, method, body) => fetch(`${base}/api/boards/${slug}${path}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  await json('/replies/2', 'POST', { text: 'PostgreSQL, the one we already run.' })
  await page.getByText('PostgreSQL, the one we already run.').waitFor()
  await shot('3-answer')
  await page.getByRole('button', { name: 'Close' }).click()
  await board.locator('html').evaluate(() => scrollTo(0, 60))
  await page.waitForTimeout(200)
  await json('', 'PUT', { source: V2, note: 'API checks the stock' })
  const changed = page.getByRole('button', { name: 'See changes 2' })
  await changed.waitFor()
  await board.locator('#api.tb-changed').waitFor()
  assert.equal(await board.locator('.tb-changed').count(), 2, 'the API box and the Mermaid node')
  assert.equal(await board.locator('.tb-pin').count(), 2)
  assert.equal(await board.locator('html').evaluate(() => scrollY), 60, 'the redraw keeps the place')
  await shot('4-changed')
  await changed.click()
  await page.getByRole('button', { name: 'See changes 1/2' }).click()
  await page.getByRole('button', { name: 'See changes 2/2' }).click()
  await board.locator('.tb-changed').waitFor({ state: 'detached' })

  // A comment whose object is gone stays readable.
  await json('', 'PUT', { source: V2.replace(/<div class="db".*?<\/div>/, '').replace(/<tb-link.*/, '') })
  await board.locator('#db').waitFor({ state: 'detached' })
  await page.getByRole('button', { name: 'Comments 2' }).click()
  await page.getByText('No longer on the board').waitFor()
  await shot('5-list')
  assert.deepEqual(errors, [])
  await page.close()
})

for (const [name, screen] of Object.entries(SCREENS)) test(`what is being talked about stays in sight when a redraw moves it, on a ${name}`, { timeout: 60000 }, async () => {
  const slug = `in-sight-${name}`, step = (i, more = '') => `<div class="box" id="s${i}"><strong>Step ${i}</strong><p>The parcel waits here until somebody has looked at it.${more}</p></div>`
  const source = (above = '', more = '') => `<h1>A parcel</h1>${above}<div class="col">${Array.from({ length: 12 }, (_, i) => step(i + 1, i === 6 ? more : '')).join('')}</div>`
  talkboard.store.show(slug, { source: source(), title: 'A parcel' })
  const page = await browser.newPage({ ...screen, locale: 'en-US' })
  page.setDefaultTimeout(5000)
  await page.goto(`${base}/${slug}`)
  const board = page.frameLocator('iframe')
  const drawn = (n) => page.waitForFunction((v) => document.querySelector('.stage iframe')?.src.includes(`/${v}`), n).then(() => board.locator('html[data-ready]').waitFor({ state: 'attached' }))
  /** Where the seventh step is, once the board has stopped moving. */
  const place = () => board.locator('#s7').evaluate(async (el) => {
    let last
    for (let same = 0; same < 10;) {
      const { top, bottom } = el.getBoundingClientRect(), now = `${top} ${bottom} ${innerHeight}`
      same = now === last ? same + 1 : 0
      last = now
      await new Promise((r) => setTimeout(r, 30))
    }
    const r = el.getBoundingClientRect()
    return { top: Math.round(r.top), whole: r.top > -1 && r.bottom < innerHeight + 1, y: Math.round(scrollY) }
  })
  const ask = (path, method, body) => fetch(`${base}/api/boards/${slug}${path}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const redraw = (text) => ask('', 'PUT', { source: text })
  await drawn(1)
  await board.locator('#s7').click()
  await page.getByLabel('Comment').last().fill('Who looks at it?')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page.locator('.message').waitFor()
  // At the lower edge, where the answer covers it on a phone as it makes the conversation taller.
  await place()
  await board.locator('#s7').evaluate((el) => scrollBy(0, el.getBoundingClientRect().bottom - innerHeight + 2))
  const before = await place()
  assert.ok(before.whole)

  // The answer comes as a longer step, with something new far above it.
  const answer = 'The shop does, and then the courier. '.repeat(6)
  await ask('/replies/1', 'POST', { text: answer })
  await page.locator('.message.ai').waitFor()
  const above = `<div class="group"><p>${'The shop packs the parcel and the courier brings it to the door. '.repeat(30)}</p></div>`
  await redraw(source(above, ` ${answer}`))
  await drawn(2)
  const after = await place()
  assert.ok(after.whole, `the whole step is in sight: ${JSON.stringify({ before, after })}`)

  // A person who has scrolled away from it is left where they are.
  await board.locator('html').evaluate(() => scrollTo(0, 0))
  await place()
  await redraw(source())
  await drawn(3)
  assert.equal((await place()).y, 0)

  // So is one who has only a part of it in sight: the line being read stays, whether or not something above it has changed.
  const parts = {
    'the end of a step taller than the screen': [answer.repeat(12), (el) => scrollBy(0, el.getBoundingClientRect().bottom - innerHeight * 0.4)],
    'the start of a step taller than the screen': [answer.repeat(12), (el) => scrollBy(0, el.getBoundingClientRect().top - innerHeight * 0.4)],
    'the last of a step that fits': ['', (el) => scrollBy(0, el.getBoundingClientRect().bottom - 15)],
  }
  let n = 3
  for (const [what, [more, read]] of Object.entries(parts)) {
    await redraw(source('', ` ${more}`))
    await drawn(++n)
    await board.locator('#s7.tb-picked').evaluate(read)
    const { top } = await place()
    for (const [change, text] of [['the last word', source('', ` ${more}`) + '<p>Done</p>'], ['something above', source(above, ` ${more}`)]]) {
      await redraw(text)
      await drawn(++n)
      const now = (await place()).top
      assert.ok(Math.abs(now - top) <= 1, `${what}, when ${change} changes: ${top} became ${now}`)
    }
  }
  await page.close()
})

for (const [name, screen] of Object.entries(SCREENS)) test(`a redraw that adds or removes the same words does not move the reader to another thing, on a ${name}`, { timeout: 60000 }, async () => {
  const slug = `same-words-${name}`, same = '<div class="box">Same</div>', note = '<p>The parcel waits here until somebody has looked at it.</p>'
  const source = (above, between = same) => `<h1>A parcel</h1>${above}${note.repeat(12)}${between}<div class="box" id="here">Here</div>${same}${note.repeat(30)}`
  talkboard.store.show(slug, { source: source(''), title: 'A parcel' })
  const page = await browser.newPage({ ...screen, locale: 'en-US' })
  page.setDefaultTimeout(5000)
  await page.goto(`${base}/${slug}`)
  const board = page.frameLocator('iframe')
  let n = 1
  const drawn = () => page.waitForFunction((v) => document.querySelector('.stage iframe')?.src.includes(`/${v}`), n).then(() => board.locator('html[data-ready] .tb-picked').waitFor({ state: 'attached' }))
  const at = () => board.locator('#here').evaluate(async (el) => {
    let last
    for (let same = 0; same < 10; await new Promise((r) => setTimeout(r, 30))) {
      const now = `${scrollY} ${el.getBoundingClientRect().top} ${innerHeight}`
      same = now === last ? same + 1 : 0
      last = now
    }
    return { y: Math.round(scrollY), top: Math.round(el.getBoundingClientRect().top) }
  })
  const redraw = async (text) => {
    await fetch(`${base}/api/boards/${slug}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ source: text }) })
    n++
    await drawn()
    return at()
  }
  await board.locator('.box', { hasText: 'Same' }).first().click()
  await drawn()
  const before = await at()
  assert.ok(before.y > 100, `the board is scrolled: ${before.y}`)

  // With as many of them as before, the words still say which one it was.
  const moved = await redraw(source(note.repeat(3)))
  assert.ok(Math.abs(moved.top - before.top) <= 1 && moved.y > before.y, JSON.stringify({ before, moved }))

  // One more, far above: the first of them is now another box. One less: so is the one that is left.
  assert.equal((await redraw(source(same + note.repeat(3)))).y, moved.y)
  await board.locator('.box', { hasText: 'Same' }).nth(1).click()
  await board.locator('[data-tb="~Same@2"].tb-picked').waitFor()
  const { y } = await at()
  assert.equal((await redraw(source(same + note.repeat(3), ''))).y, y)
  await page.close()
})

for (const [name, screen] of Object.entries(SCREENS)) test(`the name of what was pointed at keeps its words apart, on a ${name}`, { timeout: 60000 }, async () => {
  const slug = `names-${name}`
  const names = {
    '#cart': 'Cart collects 20 books', '#loan': 'Loan desk', '#late': 'Late 3 books', '#van': 'Van leaves at 9', '#sort': 'Sort by shelf',
    '#again': 'Reopened today', '#parcel': 'Parcel', '~Returnsclose at 8': 'Returns close at 8', // the key stays, for the comments that have it
    '#caps': 'Lost books', '#quote': '図書館で借りた"本を返却するとき"の手続#きの流れを説明する', // as in the source, not in the capitals of the CSS or cut where Mermaid cuts the line
  }
  talkboard.store.show(slug, { source: `<h1>A library</h1>
<div class="row"><div class="box" id="cart"><b>Cart</b><br>collects 20 books</div><div class="box" id="loan"><strong>Loan<br>desk</strong>lends</div><div class="box" id="again">Re<b>open</b>ed today</div></div>
<div id="late" style="display: flex; gap: 24px"><b>Late</b><span>3 books</span></div><p>Returns<br>close at 8</p><div class="box" id="caps" style="text-transform: uppercase">Lost books</div>
<svg viewBox="0 0 400 100" width="300"><g id="van"><rect width="160" height="80" fill="#ddd"/><text x="10" y="30">Van</text><text x="10" y="60">leaves at 9</text></g><g id="parcel"><rect x="200" width="160" height="80" fill="#ddd"/><text x="210" y="40">Par<tspan font-weight="700">cel</tspan></text></g></svg>
<pre class="mermaid">flowchart LR
  sort[Sort<br/>by shelf] --> lend[Lend]</pre>
<pre class="mermaid">flowchart LR
  quote[図書館で借りた#quot;本を返却するとき#quot;の手続#35;きの流れを説明する]</pre>` })
  const page = await browser.newPage({ ...screen, locale: 'en-US' })
  page.setDefaultTimeout(5000)
  await page.goto(`${base}/${slug}`)
  const board = page.frameLocator('iframe')
  await board.locator('html[data-ready]').waitFor({ state: 'attached' })
  assert.deepEqual(await board.locator('[data-tb="#sort"] tspan[x]').allTextContents(), ['Sort', 'by shelf'], 'Mermaid draws two lines')
  const shown = {}
  for (const key of Object.keys(names)) {
    await board.locator(`[data-tb="${key}"]`).first().click()
    await page.getByLabel('Comment').last().fill('Why?')
    shown[key] = await page.locator('aside h2').first().innerText()
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await page.getByText('Why?').first().waitFor()
    await page.getByRole('button', { name: 'Close' }).click()
  }
  assert.deepEqual(shown, names)
  assert.deepEqual(Object.fromEntries(talkboard.store.get(slug).threads.map((t) => [t.key, t.label])), names, 'the agent gets the same names')
  await page.close()
})

test('a break costs Mermaid neither the drawing nor a key, and a line cut by itself reads as one', { timeout: 60000 }, async () => {
  const long = '図書館で借りた本を返却するときの手続きの流れを説明する'
  const svg = (id, words) => `<svg viewBox="0 0 400 60" width="400"><g id="${id}"><text y="20">${words}</text></g></svg>`
  // What is drawn, and [key, name] of what can be pointed at. The first five take no break, or make a name of it: there the words stay joined.
  const cases = [
    ['erDiagram\n A ||--o{ B : has<br/>many', ['~hasmany', 'hasmany']],
    ['quadrantChart\n x-axis Low<br/>reach --> High\n Camp: [0.3, 0.6]', ['~Lowreach', 'Lowreach']],
    ['requirementDiagram\n requirement r1 {\n id: 1\n text: must<br/>work\n risk: high\n verifymethod: test\n }', ['#r1', '<<Requirement>> r1 ID: 1 Text: mustwork…']],
    ['mindmap\n root((books))\n  c<br/>d', ['#cd', 'cd']],
    ['gitGraph\n commit id: "a<br/>b"', ['~ab', 'ab']],
    ['erDiagram\n A ||--o{ B : "has<br/>many"', ['~hasmany', 'has many']],
    ['sequenceDiagram\n participant A as Loan<br/>desk\n A->>A: ok', ['#A', 'Loan desk']],
    [`flowchart LR\n a[${long}]`, ['#a', long]],
    [`flowchart LR\n a[返却<br/>${long}]`, ['#a', `返却 ${long}`]],
    ['flowchart LR\n a[The desk takes every book back]', ['#a', 'The desk takes every book back']],
  ].map(([source, name]) => [`<pre class="mermaid">${source}</pre>`, name])
  cases.push([svg('kern', '<tspan x="10">Par</tspan><tspan x="34">cel</tspan>'), ['#kern', 'Parcel']], [svg('lines', '<tspan x="10">Van</tspan><tspan x="10" dy="20">leaves</tspan>'), ['#lines', 'Van leaves']])
  const page = await browser.newPage(SCREENS.pc)
  for (const [i, [source, [key, label]]] of cases.entries()) {
    talkboard.store.show(`break-${i}`, { source: `<h1>A library</h1>${source}` })
    await page.goto(`${base}/break-${i}`)
    await page.frameLocator('iframe').locator('html[data-ready]').waitFor({ state: 'attached' })
    const { problems, objects } = await page.frames()[1].evaluate(() => globalThis.talkboardCheck())
    assert.deepEqual(problems.filter((p) => p.kind === 'mermaid'), [], source)
    assert.equal(objects.find((o) => o.key === key)?.label, label, source)
  }
  await page.close()
})

test('an answer that also resolves the thread stays until the person has read it, and a thread the person resolves folds away', { timeout: 60000 }, async () => {
  const slug = 'answered', { store } = talkboard
  store.show(slug, { source: '<h1>Library</h1><div class="row"><div class="box" id="desk">Desk</div><div class="box" id="shelf">Shelf</div></div>', title: 'Library' })
  store.comment(slug, [{ key: '#desk', label: 'Desk', text: 'An old question', version: 1 }])
  store.reply(slug, 1, { text: 'An old answer', done: true })
  const page = await browser.newPage({ ...SCREENS.phone, locale: 'en-US' })
  page.setDefaultTimeout(5000)
  const board = page.frameLocator('iframe'), button = (name) => page.getByRole('button', { name, exact: true })
  const open = async () => {
    await page.goto(`${base}/${slug}`)
    await board.locator('html[data-ready]').waitFor({ state: 'attached' })
    await page.waitForTimeout(400)
  }
  const point = async (key) => {
    await board.locator(`[data-tb="${key}"]`).first().tap()
    await page.locator('aside h2').waitFor()
    await page.waitForTimeout(300)
  }
  /** What the agent does from outside, and the time the page needs to hear of it. */
  const reply = async (id, text, done) => {
    await fetch(`${base}/api/boards/${slug}/replies/${id}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, done }) })
    await page.waitForTimeout(500)
  }
  const ask = async (label, text) => {
    await page.getByLabel(label, { exact: true }).last().fill(text)
    await button('Send').click()
    await page.locator('.talk p', { hasText: text }).waitFor()
  }
  const talk = () => page.locator('aside .talk p').allInnerTexts()
  const pins = () => board.locator('.tb-pin').count()

  // What was resolved before this browser ever saw it is history, not news.
  await open()
  assert.equal(await pins(), 0)

  // The panel is open when the answer comes.
  await point('#shelf')
  await ask('Comment', 'What if it is full?')
  await reply(2, 'The desk keeps the book.', true)
  assert.deepEqual(await talk(), ['What if it is full?', 'The desk keeps the book.'])
  await point('#shelf') // the same thing once more is still the same conversation
  assert.deepEqual(await talk(), ['What if it is full?', 'The desk keeps the book.'])
  await button('Close').click()
  await button('Comments 0').click()
  await page.getByText('Resolved 2').waitFor()
  await button('Close').click()
  assert.equal(await pins(), 0, 'read, so it folds away')

  // The page is not even open when the answer comes: the mark and the count wait for the person.
  await point('#shelf')
  await ask('Comment', 'For how long?')
  await page.goto('about:blank')
  await reply(3, 'Two days.', true)
  await open()
  assert.equal(await pins(), 1)
  await button('New replies 1').click()
  await page.getByText('Resolved 2').waitFor()
  await page.locator('aside .row', { hasText: 'Two days.' }).click()
  assert.deepEqual(await talk(), ['For how long?', 'Two days.'])
  // Writing on goes to the same thread and opens it again.
  await ask('Reply', 'And then?')
  assert.deepEqual([store.get(slug).threads.length, store.get(slug).threads[2].done], [3, false])

  // The person's own Resolve folds it away at once, with an answer in it as well.
  await reply(3, 'Then it goes back.', false)
  await button('Resolve').click()
  await page.waitForTimeout(500)
  assert.deepEqual(await talk(), [])
  await open()
  assert.equal(await pins(), 0)
  await page.close()
})

/** One phone and its tabs on a board where the agent answers and resolves in one go. */
async function reader(slug) {
  const { store } = talkboard, context = await browser.newContext({ ...SCREENS.phone, locale: 'en-US' })
  context.setDefaultTimeout(5000)
  store.show(slug, { source: '<h1>Library</h1><div class="row"><div class="box" id="desk">Desk</div><div class="box" id="shelf">Shelf</div></div>', title: 'Library' })
  const comments = (page) => page.locator('footer button', { hasText: /Comments|New replies/ })
  const open = async (page) => {
    await page.goto(`${base}/${slug}`)
    await page.frameLocator('iframe').locator('html[data-ready]').waitFor({ state: 'attached' })
    return page
  }
  return {
    context, open,
    count: (page) => comments(page).innerText(),
    talk: (page) => page.locator('aside .talk p').allInnerTexts(),
    read: async (page, words) => {
      await comments(page).click()
      await page.locator('aside .row', { hasText: words }).click()
      await page.locator('aside .talk p', { hasText: words }).last().waitFor()
    },
    /** A question this browser has seen, and its answer, which comes while the page shows something else. */
    answered: async (page, on, answer) => {
      const { id } = store.comment(slug, [{ ...on, text: `Question for: ${answer}`, version: 1 }]).threads.at(-1)
      await open(page)
      await page.goto('about:blank')
      store.reply(slug, id, { text: answer, done: true })
      await open(page)
    },
  }
}
const SHELF = { key: '#shelf', label: 'Shelf' }, WHOLE = { key: null, label: '' }

test('an answer that was read stays read, however the person leaves the page', { timeout: 60000 }, async () => {
  const { context, open, count, read, answered } = await reader('left')
  let page = await context.newPage()
  const counts = []
  for (const [on, answer, leave] of [
    [SHELF, 'then a reload', () => page.reload()],
    [WHOLE, 'then back to the list', () => page.locator('a.back').click().then(() => page.waitForURL(`${base}/`))],
    [SHELF, 'then the tab is closed', async () => {
      const next = await context.newPage()
      await Promise.all([page.waitForEvent('close'), page.close({ runBeforeUnload: true })])
      page = next
    }],
  ]) {
    await answered(page, on, answer)
    const before = await count(page)
    await read(page, answer)
    await leave()
    await open(page)
    counts.push([answer, before, await count(page)])
  }
  assert.deepEqual(counts, ['then a reload', 'then back to the list', 'then the tab is closed'].map((answer) => [answer, 'New replies 1', 'Comments 0']))
  await context.close()
})

test('what is read in one tab is read in the other, and an answer that comes while nobody looks is not', { timeout: 60000 }, async () => {
  const { context, open, count, talk, read, answered } = await reader('tabs'), { store } = talkboard
  const page = await context.newPage(), other = await context.newPage()
  await answered(page, SHELF, 'Two days.')
  await open(other)
  assert.equal(await count(other), 'New replies 1')
  await read(page, 'Two days.')
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await other.locator('footer button', { hasText: 'Comments 0' }).waitFor().catch(() => {}) // the count below says what is there instead
  const there = await count(other)
  const { id } = store.comment('tabs', [{ ...WHOLE, text: 'Who asks?', version: 1 }]).threads.at(-1)
  await fetch(`${base}/api/boards/tabs/replies/${id}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'The desk.' }) }) // both tabs hear of it and write down what they know
  await other.waitForTimeout(500)
  await open(other)
  assert.deepEqual([there, await count(other)], ['Comments 0', 'New replies 1'])
  await other.close()

  // Looking at another app and coming back leaves the conversation on the screen.
  const turn = (state) => page.evaluate((state) => {
    Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
  }, state)
  const settle = async (text, later = 0) => {
    await fetch(`${base}/api/boards/tabs/replies/${id}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, done: true }) })
    await page.clock.runFor(later)
    await page.locator('aside .talk p', { hasText: text }).waitFor()
  }
  await page.clock.install()
  await read(page, 'The desk.')
  await settle('Every morning.')
  await turn('hidden')
  await turn('visible')
  assert.deepEqual(await talk(page), ['Who asks?', 'The desk.', 'Every morning.'])
  await turn('hidden')
  await settle('And on Sunday.', 30000) // a hidden page asks only now and then
  await page.evaluate(() => addEventListener('visibilitychange', (e) => e.stopImmediatePropagation(), true)) // a page that is hidden already is not told again when it goes
  await open(page)
  assert.equal(await count(page), 'New replies 1')
  await context.close()
})

/** A browser with two boards where the agent answers, and what a person sees of that without opening a conversation. */
async function replies(slug, screen) {
  const { store } = talkboard, context = await browser.newContext({ ...screen, locale: 'en-US' })
  context.setDefaultTimeout(5000)
  const IDS = ['desk', 'shelf', 'loans'], board = (page) => page.frameLocator('iframe')
  const draw = (name) => store.show(name, { source: `<h1>Library</h1><div class="col">${IDS.map((id) => `<div class="box" id="${id}">${id}</div>`).join('')}</div>`, title: name })
  const tell = (path, body) => fetch(`${base}/api/boards/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const api = {
    context, draw, board,
    ask: (name = slug) => IDS.forEach((id) => store.comment(name, [{ key: `#${id}`, label: id, text: `What is ${id}?`, version: 1 }])),
    reply: async (id, text, { name = slug, done = false } = {}) => (await tell(`${name}/replies/${id}`, { text, done })).ok,
    open: async (page, name = slug) => {
      await page.goto(`${base}/${name}`)
      await board(page).locator('html[data-ready]').waitFor({ state: 'attached' })
      await page.waitForTimeout(400)
    },
    /** The button under the board, and the things with a dark mark of an answer. */
    sees: async (page) => [await page.locator('footer button').last().innerText(), await board(page).locator('.tb-pin').evaluateAll((pins, ids) => pins.flatMap((pin, i) => pin.matches('.answered:not(.old)') ? [ids[i]] : []), IDS)],
    read: async (page, id) => {
      await page.bringToFront() // in a tab behind another one the browser may not know yet where the frame is, and the click goes to the page around it
      await board(page).locator(`[data-tb="#${id}"]`).first().click()
      await page.locator('aside .talk').first().waitFor()
      await page.waitForTimeout(200)
      await page.getByRole('button', { name: 'Close', exact: true }).click()
      await page.waitForTimeout(200)
    },
    listed: async (page, name = slug) => {
      await page.goto(base)
      return page.locator('li', { has: page.locator(`a[href="/${name}"]`) }).locator('.about .soft > :nth-child(3)').innerText()
    },
  }
  draw(slug)
  return api
}

for (const [name, screen] of Object.entries(SCREENS)) test(`only a reply that was not read looks new, on the board and in the list, on a ${name}`, { timeout: 60000 }, async () => {
  const slug = `news-${name}`, other = `quiet-${name}`
  const { context, draw, ask, reply, open, sees, read, listed } = await replies(slug, screen), page = await context.newPage()
  draw(other)
  for (const board of [slug, other]) {
    ask(board)
    for (const id of [1, 2, 3]) await reply(id, 'An answer.', { name: board })
    await open(page, board)
    for (const id of ['desk', 'shelf', 'loans']) await read(page, id)
  }
  await page.goto('about:blank')
  await reply(2, 'One more answer.')
  assert.deepEqual([await listed(page), await listed(page, other)], ['New replies 1', 'Comments 3'])
  if (shots) await page.waitForTimeout(500), await page.screenshot({ path: join(shots, `${name}-news-home.png`) })
  await open(page)
  assert.deepEqual(await sees(page), ['New replies 1', ['shelf']])
  if (shots) await page.screenshot({ path: join(shots, `${name}-news-board.png`) })
  await page.locator('footer button').last().click()
  assert.deepEqual(await page.locator('aside .row > b').allInnerTexts(), ['shelf New', 'desk', 'loans'])
  if (shots) await page.waitForTimeout(400), await page.screenshot({ path: join(shots, `${name}-news-panel.png`) })
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await read(page, 'shelf')
  assert.deepEqual(await sees(page), ['Comments 3', []])
  await open(page)
  assert.deepEqual(await sees(page), ['Comments 3', []], 'still read after a reload')
  assert.equal(await listed(page), 'Comments 3')

  // An answer that also resolves the thread is news as well, in both places.
  await reply(1, 'It is settled.', { done: true })
  assert.equal(await listed(page), 'New replies 1')
  await open(page)
  assert.deepEqual(await sees(page), ['New replies 1', ['desk']])
  await read(page, 'desk')
  assert.deepEqual([await sees(page), await listed(page)], [['Comments 2', []], 'Comments 2'])
  await context.close()
})

for (const [name, screen] of Object.entries(SCREENS)) test(`a reply read among the resolved ones is not new once it is opened again, on a ${name}`, { timeout: 60000 }, async () => {
  const { context, ask, reply, open, sees, listed } = await replies(`fold-${name}`, screen), page = await context.newPage()
  ask()
  await reply(2, 'On the left.', { done: true })
  await open(page) // a browser that never had them open
  await page.locator('footer button').last().click()
  await page.getByText('Resolved 1').click()
  await page.getByRole('button', { name: 'Reopen' }).click()
  await page.locator('aside .row', { hasText: 'On the left.' }).waitFor()
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await page.waitForTimeout(200)
  assert.deepEqual([await sees(page), await listed(page)], [['Comments 3', []], 'Comments 3'])
  await reply(2, 'One more answer.')
  await open(page)
  assert.deepEqual(await sees(page), ['New replies 1', ['shelf']])
  await context.close()
})

for (const [name, screen] of Object.entries(SCREENS)) test(`new replies are counted under the board while a comment waits to be sent, on a ${name}`, { timeout: 60000 }, async () => {
  const { context, board, ask, reply, open, read } = await replies(`waits-${name}`, screen), page = await context.newPage()
  const buttons = () => page.locator('footer button:not(.changed)').allInnerTexts()
  ask()
  await open(page)
  await board(page).locator('[data-tb="#desk"]').click()
  await page.getByLabel('Reply').fill('Who sits there?')
  await page.getByRole('button', { name: 'Send later' }).click()
  const before = await buttons()
  talkboard.store.show(`waits-${name}`, { source: '<h1>Library</h1><div class="col"><div class="box" id="desk">desk</div><div class="box" id="shelf">shelf with books</div><div class="box" id="loans">loans</div></div>', title: 'Library', note: 'The shelf says what stands on it' })
  await reply(2, 'Where the books are.')
  await page.locator('footer .changed').waitFor()
  if (shots) await page.waitForTimeout(400), await page.screenshot({ path: join(shots, `${name}-waits.png`) })
  assert.deepEqual([before, await buttons()], [['Send all 1'], ['New replies 1', 'Send all 1']])
  const edges = await page.locator('footer > *').evaluateAll((all) => all.map((x) => x.getBoundingClientRect()).every((r) => r.left >= 0 && r.right <= innerWidth))
  assert.ok(edges, 'all of it is on the screen')
  await page.getByRole('button', { name: 'New replies 1' }).click()
  assert.equal(await page.locator('aside .row > b').first().innerText(), 'shelf New')
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await read(page, 'shelf')
  assert.deepEqual(await buttons(), ['Send all 1'])
  await context.close()
})

test('right after an update the old replies are not new, and the next one is', { timeout: 60000 }, async () => {
  // What an older page left in the browser: 0.16 counted the messages it had shown, those before it kept only the version.
  for (const [slug, left] of [['from-016', { seen: 1, met: { 1: 2, 2: 2, 3: 2 } }], ['from-015', { seen: 1 }]]) {
    const { context, ask, reply, open, sees, listed } = await replies(slug, SCREENS.pc), page = await context.newPage()
    ask()
    for (const id of [1, 2, 3]) await reply(id, 'An old answer.')
    await page.goto(`${base}/icon.svg`)
    await page.evaluate(([slug, left]) => Object.entries(left).forEach(([k, v]) => localStorage.setItem(`talkboard-${k}-${slug}`, JSON.stringify(v))), [slug, left])
    const before = await listed(page)
    await open(page)
    const old = await sees(page)
    await page.goto('about:blank')
    await reply(3, 'A new answer.')
    assert.deepEqual([before, old, await listed(page)], ['Comments 3', ['Comments 3', []], 'New replies 1'], slug)
    await open(page)
    assert.deepEqual(await sees(page), ['New replies 1', ['loans']], slug)
    await context.close()
  }
})

test('a reply read in one tab is read in the others, and one that comes to a hidden tab is not', { timeout: 60000 }, async () => {
  const slug = 'news-tabs', { context, draw, board, ask, reply, open, sees, read, listed } = await replies(slug, SCREENS.pc)
  const one = await context.newPage(), two = await context.newPage(), list = await context.newPage()
  await one.addInitScript(() => addEventListener('storage', (e) => e.stopImmediatePropagation(), true)) // a page that is frozen hears nothing of other tabs
  ask()
  for (const id of [1, 2, 3]) await reply(id, 'An answer.')
  await open(one)
  await open(two)
  assert.equal(await listed(list), 'New replies 3')
  await read(two, 'desk')
  await read(one, 'shelf') // does not take back what the other tab wrote down
  assert.deepEqual(await sees(two), ['New replies 1', ['loans']])
  assert.equal(await list.locator('li', { has: list.locator(`a[href="/${slug}"]`) }).locator('.about .soft > :nth-child(3)').innerText(), 'New replies 1', 'the list follows without a reload')

  const turn = (state) => two.evaluate((state) => {
    Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
  }, state)
  await board(two).locator('[data-tb="#loans"]').click()
  await two.locator('aside .talk').waitFor()
  await turn('hidden')
  await reply(3, 'While you were away.')
  await two.waitForTimeout(500)
  assert.equal(await listed(list), 'New replies 1')
  await turn('visible') // the conversation is still on the screen
  assert.equal(await listed(list), 'Comments 3')

  // Drawn again under the same name, where the threads are numbered from 1 again.
  talkboard.store.remove(slug)
  draw(slug)
  ask()
  await reply(1, 'An answer on the new board.')
  assert.equal(await listed(list), 'New replies 1')
  await context.close()
})

test('the tabs say how many replies are new while the person is in another tab, and stop once they are read', { timeout: 60000 }, async () => {
  const slug = 'title-news', other = 'title-other', { context, draw, ask, reply, open, read } = await replies(slug, SCREENS.pc)
  draw(other)
  ask()
  ask(other)
  const page = await context.newPage(), list = await context.newPage()
  await list.route('**/api/boards', async (route) => { // without what the other tests left unread
    const response = await route.fetch()
    await route.fulfill({ response, json: (await response.json()).filter((b) => [slug, other].includes(b.slug)) })
  })
  await context.addInitScript(() => {
    let state = 'visible'
    Object.defineProperty(document, 'visibilityState', { get: () => state })
    globalThis.turn = (to) => (state = to, document.dispatchEvent(new Event('visibilitychange', { bubbles: true })))
  })
  await context.clock.install()
  /** What the two tabs are called, once that is `want` or has had its time. */
  const named = async (...want) => {
    for (const [i, tab] of [page, list].entries()) for (let n = 0; n < 30 && (await tab.title()) !== want[i]; n++) await tab.waitForTimeout(100)
    assert.deepEqual([await page.title(), await list.title()], want)
  }
  const later = () => context.clock.runFor(30000) // a hidden page asks only now and then

  await open(page)
  await list.goto(base)
  await named('title-news — talkboard', 'talkboard')
  for (const tab of [page, list]) await tab.evaluate(() => globalThis.turn('hidden'))
  await reply(1, 'An answer.')
  await later()
  await named('(1) title-news — talkboard', '(1) talkboard')
  await reply(2, 'Another answer.')
  await reply(1, 'An answer on the other board.', { name: other })
  await later()
  await named('(2) title-news — talkboard', '(3) talkboard')

  await page.evaluate(() => globalThis.turn('visible'))
  await read(page, 'desk')
  await named('(1) title-news — talkboard', '(2) talkboard')
  await read(page, 'shelf')
  await named('title-news — talkboard', '(1) talkboard')
  await open(page, other)
  await named('(1) title-other — talkboard', '(1) talkboard')
  await read(page, 'desk')
  await named('title-other — talkboard', 'talkboard')
  await context.close()
})

/** Two tabs of one board, as when a link is opened again, and what a person does with comments that are to be sent later. */
async function twoTabs(slug) {
  talkboard.store.show(slug, { source: V1, title: 'Order flow' })
  const context = await browser.newContext({ ...SCREENS.pc, locale: 'en-US' })
  context.setDefaultTimeout(5000)
  const open = async (page) => {
    await page.goto(`${base}/${slug}`)
    await page.frameLocator('iframe').locator('html[data-ready]').waitFor({ state: 'attached' })
  }
  const write = async (page, key, text, how) => {
    await page.frameLocator('iframe').locator(`[data-tb="${key}"]`).click()
    await page.getByLabel('Comment').last().fill(text)
    await page.getByRole('button', { name: how, exact: true }).click()
    await page.waitForTimeout(500) // sent, and told to the other tab
  }
  const sendAll = async (page) => {
    const button = page.locator('footer button', { hasText: 'Send all' })
    if (await button.count()) await button.click()
    await page.waitForTimeout(500)
  }
  const [one, two] = [await context.newPage(), await context.newPage()]
  return { context, one, two, open, write, sendAll, sent: () => talkboard.store.get(slug).threads.map((x) => x.messages[0].text) }
}

test('with eight boards open in tabs the last one is still drawn, a comment is still sent, and a tab catches up when it is shown', { timeout: 60000 }, async () => {
  const context = await browser.newContext({ ...SCREENS.pc, locale: 'en-US' })
  context.setDefaultTimeout(5000)
  // Without a window every tab counts as shown, so the test says which one is.
  await context.addInitScript(() => {
    let state = 'visible'
    Object.defineProperty(document, 'visibilityState', { get: () => state })
    globalThis.turn = (to) => (state = to, document.dispatchEvent(new Event('visibilitychange', { bubbles: true })))
  })
  const drawn = (page) => page.frameLocator('iframe').locator('html[data-ready]').waitFor({ state: 'attached' }).then(() => true, () => false)
  const seen = [], pages = []
  for (let n = 1; n <= 8 && !seen.includes(false); n++) {
    talkboard.store.show(`tab-${n}`, { source: V1, title: `Tab ${n}` })
    await pages.at(-1)?.evaluate(() => globalThis.turn('hidden'))
    const page = await context.newPage()
    pages.push(page)
    seen.push(await page.goto(`${base}/tab-${n}`).then(() => drawn(page), () => false))
  }
  assert.deepEqual(seen, Array(8).fill(true))
  await pages[7].frameLocator('iframe').locator('[data-tb="#api"]').click()
  await pages[7].getByLabel('Comment').last().fill('Does it check the stock?')
  await pages[7].getByRole('button', { name: 'Send', exact: true }).click()
  await pages[7].locator('aside .talk').waitFor()
  assert.equal(talkboard.store.get('tab-8').threads.length, 1)

  // What is drawn while a tab is away is there when the person comes back to it, and so is what is drawn after that.
  const draw = (n, title) => fetch(`${base}/api/boards/tab-${n}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ source: V2, title }) })
  await draw(1, 'Drawn while away')
  await pages[7].evaluate(() => globalThis.turn('hidden'))
  await pages[0].evaluate(() => globalThis.turn('visible'))
  await pages[0].waitForFunction(() => document.title.startsWith('Drawn while away'))
  await draw(1, 'Drawn while shown')
  await pages[0].waitForFunction(() => document.title.startsWith('Drawn while shown'))
  await context.close()
})

test('a board opened in a tab behind this one is drawn and named before somebody looks at it', { timeout: 60000 }, async () => {
  talkboard.store.show('behind', { source: V1, title: 'Behind' })
  const context = await browser.newContext({ ...SCREENS.pc, locale: 'en-US' }), page = await context.newPage()
  await page.addInitScript(() => Object.defineProperty(document, 'visibilityState', { value: 'hidden' }))
  await page.goto(`${base}/behind`)
  await page.frameLocator('iframe').locator('html[data-ready]').waitFor({ state: 'attached' })
  assert.match(await page.title(), /^Behind/)
  await context.close()
})

test('comments kept for later in two tabs are all still there, and each is sent once', { timeout: 60000 }, async () => {
  const { context, one, two, open, write, sent } = await twoTabs('later')
  const button = (page, count = '') => page.locator('footer button', { hasText: `Send all ${count}` })
  await open(one)
  await open(two)
  await write(one, '#api', 'Does it check the stock?', 'Send later')
  await button(two, 1).waitFor() // neither tab is opened again: each follows the other
  await write(two, '#db', 'Which database?', 'Send later')
  await button(one, 2).waitFor()
  await button(two, 2).click()
  await button(one).waitFor({ state: 'detached' })
  assert.deepEqual(sent(), ['Does it check the stock?', 'Which database?'])
  await context.close()
})

test('a tab that slept through it neither drops what another tab kept nor sends it again', { timeout: 60000 }, async () => {
  const { context, one, two, open, write, sendAll, sent } = await twoTabs('slept')
  await one.addInitScript(() => addEventListener('storage', (e) => e.stopImmediatePropagation(), true)) // a page that is frozen or cached hears nothing of other tabs
  await open(one)
  await open(two)
  await write(two, '#api', 'Does it check the stock?', 'Send later')
  await write(one, '#db', 'Which database?', 'Send')
  assert.deepEqual(sent(), ['Does it check the stock?', 'Which database?'])
  await write(two, '#board', 'Who looks at it?', 'Send later')
  await open(one)
  await sendAll(two)
  await sendAll(one)
  assert.deepEqual(sent(), ['Does it check the stock?', 'Which database?', 'Who looks at it?'])
  await context.close()
})

test('on a slow connection each comment is sent once, and what is written meanwhile stays', { timeout: 60000 }, async () => {
  const slug = 'slow'
  talkboard.store.show(slug, { source: V1, title: 'Order flow' })
  const page = await browser.newPage({ ...SCREENS.pc, locale: 'en-US' })
  page.setDefaultTimeout(5000)
  let reach = true, asked = 0, answered = 0, last = 0
  await page.route('**/comments', async (route) => {
    asked++
    const answer = reach && await route.fetch()
    await new Promise((r) => setTimeout(r, 700))
    await (answer ? route.fulfill({ response: answer }) : route.abort())
    answered++
    last = Date.now()
  })
  await page.goto(`${base}/${slug}`)
  await page.frameLocator('iframe').locator('html[data-ready]').waitFor({ state: 'attached' })
  const box = page.locator('aside textarea'), press = (name) => page.getByRole('button', { name, exact: true }).click()
  const point = (key) => page.frameLocator('iframe').locator(`[data-tb="${key}"]`).click()
  /** Until every request has its answer and no other one follows. An answer now and then takes two seconds to reach the page. */
  const arrived = async () => {
    last = Date.now()
    while (asked > answered || Date.now() - last < 500) await page.waitForTimeout(50)
  }
  const sent = (key) => talkboard.store.get(slug).threads.filter((x) => x.key === key).flatMap((x) => x.messages.map((m) => m.text))
  const found = {}

  await point('#api')
  await box.fill('Why two of them?')
  await box.press('Control+Enter')
  await box.press('Control+Enter')
  await arrived()
  found.pressedTwice = [sent('#api'), await box.inputValue()]

  await box.evaluate((el) => { // the key is still down when the answer comes, until the box is seen empty
    const ask = window.fetch
    window.fetch = async (...a) => {
      const answer = await ask(...a), { port1, port2 } = new MessageChannel(), end = performance.now() + 50
      port1.onmessage = () => {
        if (!el.value || performance.now() > end) return
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }))
        port2.postMessage(0)
      }
      port2.postMessage(0)
      window.fetch = ask
      return answer
    }
  })
  await box.fill('Is it held down?')
  await box.press('Control+Enter')
  await arrived()
  found.heldDown = [sent('#api').slice(1), await box.inputValue()]

  await box.fill('Who pays?')
  await press('Send')
  await page.waitForTimeout(100)
  await box.press('End')
  await box.pressSequentially(' And when?')
  await arrived()
  found.writtenMeanwhile = [sent('#api').slice(-1), await box.inputValue()]

  await point('#db')
  await box.fill('Which database?')
  await press('Send')
  await press('Close')
  await point('#db') // open again before the answer of the server, and sent once more
  await box.press('Control+Enter')
  await arrived()
  found.openedAgain = [sent('#db'), await box.inputValue()]
  await box.fill('How large is it?')
  await press('Send')
  await press('Close')
  await arrived()
  await point('#db')
  found.closed = [sent('#db').slice(-1), await box.inputValue()]

  await point('#board')
  await box.fill('Who looks at it?')
  await press('Send later')
  await press('Send all 1')
  await point('#stop')
  await box.fill('Does it stop here?')
  await press('Send')
  await arrived()
  found.together = [sent('#board'), sent('#stop')]

  reach = false
  await box.fill('Does this arrive?')
  await press('Send')
  await press('Close')
  await point('#stop')
  await arrived()
  found.lost = [sent('#stop').length, await box.inputValue(), await page.getByText('Not sent. Your text is still here').first().isVisible()]

  assert.deepEqual(found, {
    pressedTwice: [['Why two of them?'], ''],
    heldDown: [['Is it held down?'], ''],
    writtenMeanwhile: [['Who pays?'], 'And when?'],
    openedAgain: [['Which database?'], ''],
    closed: [['How large is it?'], ''],
    together: [['Who looks at it?'], ['Does it stop here?']],
    lost: [1, 'Does this arrive?', true],
  })
  await page.close()
})

test('a comment without an answer holds up no other one, and its box shows that it is on its way', { timeout: 60000 }, async () => {
  const slug = 'held'
  talkboard.store.show(slug, { source: V1, title: 'Order flow' })
  const page = await browser.newPage({ ...SCREENS.pc, locale: 'en-US' })
  page.setDefaultTimeout(5000)
  const held = []
  let hold = true
  await page.route('**/comments', async (route) => { // the server has the comment, and its answer waits for answer()
    const response = await route.fetch()
    if (hold) await new Promise((r) => held.push(r))
    await route.fulfill({ response })
  })
  const answer = () => held.splice(0).forEach((r) => r())
  await page.goto(`${base}/${slug}`)
  await page.frameLocator('iframe').locator('html[data-ready]').waitFor({ state: 'attached' })
  const box = page.locator('aside textarea'), button = (name) => page.getByRole('button', { name, exact: true })
  const point = (key) => page.frameLocator('iframe').locator(`[data-tb="${key}"]`).click()
  const sent = (key) => talkboard.store.get(slug).threads.filter((x) => x.key === key).flatMap((x) => x.messages.map((m) => m.text))
  /** Whether it comes true within 4 seconds. */
  const soon = async (is) => {
    for (const end = Date.now() + 4000; Date.now() < end; await page.waitForTimeout(50)) if (await is()) return true
    return false
  }
  const sending = async () => [await page.locator('aside .actions button[aria-busy="true"]').count(), await page.locator('aside .actions button', { hasText: 'Send later' }).getAttribute('aria-disabled')]
  const found = {}

  await point('#api')
  await box.fill('Why two of them?')
  await box.press('Control+Enter')
  await soon(() => held.length)
  found.sending = await sending()
  await button('Close').click()
  await point('#api')
  found.openedAgain = await sending()
  await box.fill('Why three of them?') // other words than those on their way
  // The page itself presses a button that shows it is busy: Playwright would wait for it.
  await page.locator('aside .actions button', { hasText: 'Send later' }).evaluate((el) => el.click())
  await box.press('Control+Enter')

  hold = false
  await point('#db')
  await box.fill('Which database?')
  await button('Send').click()
  found.passed = await soon(async () => sent('#db').length && !(await box.inputValue()))
  await box.fill('How large is it?')
  await page.locator('aside .actions button').last().evaluate((el) => el.click())
  found.passedAgain = await soon(() => sent('#db').length > 1)
  await point('#board')
  await box.fill('Who looks at it?')
  await button('Send later').click()
  answer()
  await point('#api')
  found.free = await soon(async () => String(await sending()) === '0,')
  found.edited = [sent('#api'), await box.inputValue()]
  await page.waitForTimeout(300)
  found.later = [sent('#board'), await button('Comments 2').count(), await page.evaluate((name) => JSON.parse(localStorage.getItem(name) ?? '[]').map((d) => d.text), `talkboard-kept-${slug}`)]
  assert.deepEqual(found, {
    sending: [1, 'true'], openedAgain: [1, 'true'],
    passed: true, passedAgain: true, free: true,
    edited: [['Why two of them?'], 'Why three of them?'],
    later: [[], 1, ['Who looks at it?']],
  })

  hold = true // what was kept goes out with one comment, and is neither sent again by the next one nor by "Send all"
  await box.fill('Why?')
  await button('Send').click()
  await soon(() => held.length)
  await point('#stop')
  await box.fill('Does it stop here?')
  await button('Send').click()
  await soon(() => held.length > 1)
  await button('Close').click()
  await button('Send all 1').click()
  answer()
  assert.ok(await soon(async () => !(await page.getByText('Send all').count())))
  assert.deepEqual([sent('#board'), sent('#stop')], [['Who looks at it?'], ['Does it stop here?']])
  await page.close()
})

test('every button says when nothing was changed, and on a slow connection two presses do it once', { timeout: 120000 }, async () => {
  for (const [name, screen] of Object.entries(SCREENS)) {
    const { store } = talkboard, talked = `talked-${name}`, title = (x) => `${x} on a ${name}`, board = (x) => `${x}-${name}`
    store.show(talked, { source: V1, title: title('Talked') })
    for (const [key, text, answer] of [['#api', 'Who cancels?', 'The night job.'], ['#db', 'Which database?', 'The old one.']]) store.comment(talked, [{ key, label: key, text }]), store.reply(talked, key === '#api' ? 1 : 2, { text: answer })
    store.settle(talked, 2, true)
    for (const x of ['Starred', 'Renamed', 'Deleted', 'Trashed']) store.show(board(x.toLowerCase()), { source: `<h1>${x}</h1>`, title: title(x) })
    store.remove(board('trashed'))

    const context = await browser.newContext({ ...screen, locale: 'en-US' })
    context.setDefaultTimeout(5000)
    let cut = true
    await context.route(/\/api\//, async (route) => {
      if (route.request().method() === 'GET' && !route.request().url().includes('/pdf/')) return route.continue()
      if (cut) return route.abort()
      const response = await route.fetch()
      await new Promise((r) => setTimeout(r, 600))
      await route.fulfill({ response })
    })
    const button = (on, label) => on.getByRole('button', { name: label, exact: true })
    /** Whether it comes true within 4 seconds. A page that went blank has nothing to ask. */
    const soon = async (is) => {
      for (const end = Date.now() + 4000; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) if (await is()) return true
      return false
    }
    const says = (on, words) => soon(() => on.getByText(words, { exact: true }).first().isVisible())
    /** Whether the words can be read where they are: on a phone the reply box lies over the end of a conversation. */
    const uncovered = (on, words) => on.getByText(words, { exact: true }).evaluateAll(([el]) => {
      const { left, top, bottom } = el?.getBoundingClientRect() ?? {}
      return !!el && [top + 2, bottom - 2].every((y) => document.elementFromPoint(left + 20, y) === el)
    })
    const messages = () => store.get(talked).threads.map((x) => x.messages.map((m) => m.text))

    const list = await context.newPage(), dialog = list.getByRole('dialog'), ask = list.getByRole('alertdialog')
    await list.goto(base)
    await button(list, `Favorite: ${title('Starred')}`).evaluate((el) => el.scrollIntoView({ block: 'end' })) // the message goes above the list
    await button(list, `Favorite: ${title('Starred')}`).click()
    const failed = { favorite: [await says(list, 'Not changed. Try again'), await uncovered(list, 'Not changed. Try again')] }
    if (shots) await list.screenshot({ path: join(shots, `cut-star-${name}.png`) })
    await button(list, `Delete: ${title('Deleted')}`).click()
    await button(ask, 'Move to trash').click()
    failed.delete = [await says(list, 'Not deleted'), await list.getByRole('link', { name: title('Deleted') }).count()]
    await ask.waitFor({ state: 'hidden' })
    await button(list, `Rename: ${title('Renamed')}`).click()
    await dialog.getByRole('textbox').fill(title('New name'))
    await button(dialog, 'Save').click()
    failed.rename = [await says(dialog, 'Not saved. Try again'), await dialog.getByRole('textbox').inputValue()]
    assert.deepEqual(failed, { favorite: [true, true], delete: [true, 1], rename: [true, title('New name')] }, name)

    cut = false
    await button(dialog, 'Save').dblclick()
    await dialog.waitFor({ state: 'hidden' })
    await button(list, `Favorite: ${title('Starred')}`).dblclick()
    await button(list, `Delete: ${title('Deleted')}`).click()
    await button(ask, 'Move to trash').dblclick()
    await button(list, `Delete: ${title('Deleted')}`).waitFor({ state: 'detached' })
    await list.waitForTimeout(900) // the answer to the second press
    assert.deepEqual([store.get(board('renamed')).title, store.get(board('starred')).favorite, store.has(board('deleted')), await list.locator('.problem').allInnerTexts()], [title('New name'), true, false, []], name)

    cut = true
    await list.goto(`${base}/?trash`)
    const restore = button(list, `Restore: ${title('Trashed')}`)
    await restore.click()
    assert.deepEqual([await says(list, 'Not restored. Try again'), await restore.count()], [true, 1], name)
    cut = false
    await restore.dblclick()
    await restore.waitFor({ state: 'detached' })
    assert.deepEqual([store.has(board('trashed')), store.has(`${board('trashed')}-2`)], [true, false], name)
    await list.close()

    cut = true
    const page = await context.newPage(), box = page.locator('aside textarea')
    await page.goto(`${base}/${talked}`)
    await page.frameLocator('iframe').locator('html[data-ready]').waitFor({ state: 'attached' })
    await button(page, 'Export').click()
    await page.getByText('PDF', { exact: true }).click()
    assert.ok(await says(page, 'The file could not be made.'), name)
    await button(page.getByRole('alertdialog'), 'Cancel').click()
    await page.frameLocator('iframe').locator('[data-tb="#api"]').click()
    await box.fill('And who is told?')
    await button(page, 'Send').click()
    assert.deepEqual([await says(page, 'Not sent. Your text is still here'), await box.inputValue()], [true, 'And who is told?'], name)
    await button(page, 'Send later').click()
    await button(page, 'Send all 1').click()
    assert.deepEqual([await says(page, 'Not sent. Your text is still here'), await button(page, 'Send all 1').count()], [true, 1], name)
    cut = false
    await button(page, 'Send all 1').dblclick()
    await button(page, 'Comments 1').click()
    assert.deepEqual(messages(), [['Who cancels?', 'The night job.', 'And who is told?'], ['Which database?', 'The old one.']], name)

    cut = true
    await page.getByText('Resolved 1').click()
    await button(page, 'Reopen').click()
    assert.deepEqual([await says(page, 'Not changed. Try again'), await uncovered(page, 'Not changed. Try again'), await page.getByText('The old one.').count(), store.get(talked).threads[1].done], [true, true, 1, true], name)
    if (shots) await page.screenshot({ path: join(shots, `cut-reopen-${name}.png`) })
    cut = false
    await button(page, 'Reopen').dblclick()
    assert.ok(await soon(() => button(page, 'Reopen').count().then((n) => !n)) && !store.get(talked).threads[1].done, name)

    cut = true
    await page.locator('aside button.row', { hasText: '#api' }).click()
    await box.fill('Half a thought')
    await button(page, 'Resolve').click()
    assert.deepEqual([await says(page, 'Not changed. Try again'), await uncovered(page, 'Not changed. Try again'), await page.getByText('The night job.').count(), await box.count() && await box.inputValue()], [true, true, 1, 'Half a thought'], name)
    if (shots) await page.screenshot({ path: join(shots, `cut-resolve-${name}.png`) })
    cut = false
    await button(page, 'Resolve').dblclick()
    assert.ok(await soon(() => button(page, 'Resolve').count().then((n) => !n)) && store.get(talked).threads[0].done, name)
    assert.equal(await box.inputValue(), 'Half a thought', name)

    // The agent answers while the person resolves. What the server said before that must not take the answer off the screen.
    await page.frameLocator('iframe').locator('[data-tb="#db"]').click()
    const settled = page.waitForResponse(/\/done\/2$/)
    await button(page, 'Resolve').click()
    assert.ok(await soon(async () => store.get(talked).threads[1].done), name)
    await fetch(`${base}/api/boards/${talked}/replies/2`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'One more thing.' }) })
    const came = await says(page, 'One more thing.')
    await settled
    await page.waitForTimeout(200)
    assert.deepEqual([came, await page.getByText('One more thing.').count()], [true, 1], name)
    await context.close()
    store.favorite(board('starred'), false)
    for (const slug of [talked, ...['starred', 'renamed', 'trashed'].map(board)]) store.remove(slug) // the next tests look at the list
  }
})

test('what a button could not change is said beside it each time, and no longer than it is true', { timeout: 90000 }, async () => {
  const { store } = talkboard, said = 'Not changed. Try again'
  for (const [name, screen] of Object.entries({ ...SCREENS, small: { ...SCREENS.phone, viewport: { width: 360, height: 560 } }, lying: { ...SCREENS.phone, viewport: { width: 844, height: 390 } } })) {
    const slug = `unchanged-${name}`
    store.show(slug, { source: V1, title: slug })
    store.comment(slug, [{ key: '#api', label: 'Order API', text: 'Who cancels an order that nobody paid for?\n'.repeat(12) }])
    store.reply(slug, 1, { text: 'The night job does.\n'.repeat(12) })
    const page = await browser.newPage({ ...screen, locale: 'en-US' })
    page.setDefaultTimeout(5000)
    let lost = (route) => route.abort()
    await page.route(/\/done\//, (route) => lost(route))
    await page.goto(`${base}/${slug}`)
    await page.frameLocator('iframe').locator('html[data-ready]').waitFor({ state: 'attached' })
    await page.frameLocator('iframe').locator('[data-tb="#api"]').click()
    const button = page.getByRole('button', { name: 'Resolve', exact: true }), problem = page.getByText(said, { exact: true })
    await button.waitFor()
    const readable = []
    for (const press of [1, 2]) {
      // Only the upper edge of the button looks out from above the reply box.
      // Pressed from inside the page: on a busy computer it may move between a measurement and a click of the mouse.
      await page.locator('.talk button:not([aria-busy=true], [aria-disabled=true], :disabled)').waitFor()
      const gone = page.waitForEvent('requestfailed')
      await button.evaluate((el) => {
        const panel = el.closest('aside'), box = panel.querySelector('.composer')
        for (let i = 0; i < 3; i++) panel.scrollTop += el.getBoundingClientRect().top + 12 - box.getBoundingClientRect().top
        el.click()
      })
      await gone
      await problem.waitFor()
      await page.waitForTimeout(200)
      readable.push(await problem.evaluate((el) => {
        const { left, top, bottom } = el.getBoundingClientRect()
        return [top + 2, bottom - 2].every((y) => document.elementFromPoint(left + 20, y) === el)
      }))
      if (shots) await page.screenshot({ path: join(shots, `unchanged-${name}-${press}.png`) })
    }
    assert.deepEqual(readable, [true, true], name)

    // The server resolves it, and only its answer is lost. A reply from just before keeps the conversation on the screen.
    lost = async (route) => (store.reply(slug, 1, { text: 'I am on it.' }), await route.fetch(), route.abort())
    await button.click()
    await page.getByRole('button', { name: 'Reopen', exact: true }).waitFor()
    await page.waitForTimeout(300)
    assert.deepEqual([store.get(slug).threads[0].done, await problem.count()], [true, 0], `${name}: it was changed`)
    await page.close()
    store.remove(slug)
  }

  for (let i = 0; i < 12; i++) store.show(`shelf-${i}`, { source: '<h1>Shelf</h1>', title: `Shelf ${i}` })
  const list = await browser.newPage({ ...SCREENS.phone, locale: 'en-US' })
  await list.route(/\/favorite$/, (route) => route.abort())
  await list.goto(base)
  const inSight = () => list.getByText(said, { exact: true }).evaluate((el) => el.getBoundingClientRect().bottom > 0)
  const seen = []
  for (const press of [1, 2]) {
    await list.getByRole('button', { name: 'Favorite: Shelf 2', exact: true }).click()
    await list.getByText(said, { exact: true }).waitFor()
    await list.waitForTimeout(200)
    seen.push(await inSight())
    await list.evaluate(() => document.querySelector('.problem').getAnimations().forEach((x) => x.finish())) // the seconds it stays
    seen.push(await inSight())
  }
  assert.deepEqual(seen, [true, false, true, false], 'it does not lie over the list for good')
  await list.close()
  for (let i = 0; i < 12; i++) store.remove(`shelf-${i}`)
})

test('a person renames a board from the list, and locks it with a star', { timeout: 60000 }, async () => {
  talkboard.store.show('named', { source: '<h1>Old name</h1>', title: 'Old name' })
  talkboard.store.comment('named', [{ text: 'Hm' }])
  const context = await browser.newContext({ ...SCREENS.phone, locale: 'ja-JP' }), page = await context.newPage()
  page.setDefaultTimeout(5000)
  await page.goto(base)
  if (shots) await page.waitForTimeout(500), await page.screenshot({ path: join(shots, 'rename-list.png') })
  await page.getByRole('button', { name: 'Rename: Old name' }).click()
  const dialog = page.getByRole('dialog'), name = dialog.getByRole('textbox', { name: 'Name' })
  assert.equal(await name.inputValue(), 'Old name')
  await page.waitForTimeout(300)
  assert.ok(await name.evaluate((el) => el === document.activeElement), 'ready to type')
  if (shots) await page.waitForTimeout(500), await page.screenshot({ path: join(shots, 'rename-ask.png') })
  await name.fill(' ')
  assert.ok(await dialog.getByRole('button', { name: 'Save' }).isDisabled())
  await name.fill('秋のメニュー')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await dialog.waitFor({ state: 'hidden' })
  await page.getByRole('link', { name: '秋のメニュー' }).waitFor()
  assert.equal(talkboard.store.get('named').title, '秋のメニュー')

  const star = page.getByRole('button', { name: 'Favorite: 秋のメニュー' }), remove = page.getByRole('button', { name: 'Delete: 秋のメニュー' })
  const pressed = (on) => page.getByRole('button', { name: 'Favorite: 秋のメニュー', pressed: on }).waitFor()
  await star.click()
  await pressed(true)
  assert.equal(talkboard.store.get('named').favorite, true)
  await page.getByText('Unstar to delete').waitFor()
  if (shots) await page.screenshot({ path: join(shots, 'favorite.png') })
  assert.equal(await remove.count(), 0, 'a favorite is locked')
  await star.click()
  await pressed(false)
  await remove.click()
  await page.getByRole('alertdialog').waitFor()
  await context.close()
})

test('a person copies the ID of a board, also where the browser has no clipboard to offer, and a command takes it', { timeout: 60000 }, async () => {
  talkboard.store.show('在庫-2', { source: '<h1>Stock</h1>', title: 'Stock room' })
  for (const plain of [false, true]) { // plain: as over HTTP on the same Wi-Fi
    const context = await browser.newContext({ ...SCREENS.phone, permissions: ['clipboard-read', 'clipboard-write'] }), page = await context.newPage()
    page.setDefaultTimeout(5000)
    for (const path of ['', '/在庫-2']) {
      await page.goto(base + path)
      await page.evaluate(() => navigator.clipboard.writeText('something else'))
      if (plain) await page.evaluate(() => (window.real = navigator.clipboard, Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })))
      const button = page.getByRole('button', { name: 'Copy ID: 在庫-2' })
      await button.click()
      await page.getByRole('status').filter({ hasText: /^Copied$/ }).waitFor()
      assert.ok(await button.evaluate((el) => el === document.activeElement), 'the keyboard stays where it was')
      const copied = await page.evaluate(() => (window.real ?? navigator.clipboard).readText())
      assert.equal(copied, '在庫-2')
      assert.equal((await fetch(`${base}/api/boards/${encodeURIComponent(copied)}/source`)).status, 200)
    }
    await context.close()
  }
})

test('a person deletes a board from the list, and one with the same name starts clean', { timeout: 60000 }, async () => {
  const draw = (text) => talkboard.store.show('wiped', { source: `<div class="box" id="a">${text}</div>`, title: 'Wiped board' })
  draw('one'), draw('two')
  const context = await browser.newContext({ ...SCREENS.phone, locale: 'ja-JP' }), page = await context.newPage(), open = await context.newPage()
  page.setDefaultTimeout(5000)
  await open.goto(`${base}/wiped`)
  await open.frameLocator('iframe').locator('html[data-ready]').waitFor({ state: 'attached' })
  await page.goto(base)
  await page.bringToFront() // behind another page the dialog moves at one frame a second
  const button = page.getByRole('button', { name: 'Delete: Wiped board' }), dialog = page.getByRole('alertdialog')
  await button.click()
  if (shots) await page.waitForTimeout(500), await page.screenshot({ path: join(shots, 'delete-ask.png') })
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  assert.ok(talkboard.store.has('wiped'))
  await button.click()
  await dialog.getByRole('button', { name: 'Move to trash' }).click()
  await button.waitFor({ state: 'detached' })
  assert.equal(talkboard.store.has('wiped'), false)
  await open.getByText('This board was deleted').waitFor()

  await page.getByRole('link', { name: 'Trash' }).click()
  const restore = page.getByRole('button', { name: 'Restore: Wiped board' })
  await page.frameLocator('.thumb iframe').first().getByText('two').waitFor()
  if (shots) await page.waitForTimeout(500), await page.screenshot({ path: join(shots, 'trash.png') })
  await restore.click()
  await restore.waitFor({ state: 'detached' })
  if (shots) await page.screenshot({ path: join(shots, 'trash-empty.png') })
  await open.frameLocator('iframe').getByText('two').waitFor()
  await page.getByRole('link', { name: 'Boards' }).click()
  await button.click()
  await dialog.getByRole('button', { name: 'Move to trash' }).click()
  await button.waitFor({ state: 'detached' })

  draw('new')
  await open.reload()
  await open.frameLocator('iframe').locator('html[data-ready]').waitFor({ state: 'attached' })
  await fetch(`${base}/api/boards/wiped`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ source: '<div class="box" id="a">newer</div>' }) })
  await open.getByRole('button', { name: 'See changes 1' }).waitFor()
  await context.close()
})

test('an icon is part of its box: nothing extra to point at, and it leaves the words alone', { timeout: 60000 }, async () => {
  talkboard.store.show('icons', { source: '<h1 icon="book">Icons</h1><div class="row"><div class="box" id="a" icon="database"><strong>A</strong>words</div><div class="box" id="b">B</div></div><tb-link from="a" to="b"></tb-link>', title: 'Icons' })
  const page = await browser.newPage({ ...SCREENS.phone })
  await page.goto(`${base}/icons`)
  const frame = await (await page.waitForSelector('iframe')).contentFrame()
  await frame.waitForSelector('html[data-ready]', { state: 'attached' })
  const seen = await frame.evaluate(() => {
    const { problems, objects } = globalThis.talkboardCheck()
    const icon = document.querySelector('#a > .tb-icon'), words = document.querySelector('#a > strong')
    return { problems, keys: objects.map((o) => o.key), drawn: getComputedStyle(icon).maskImage.startsWith('url("data:'), clear: icon.getBoundingClientRect().right < words.getBoundingClientRect().left }
  })
  assert.deepEqual(seen, { problems: [], keys: ['~Icons', '#a', '#b', '#a>b'], drawn: true, clear: true })
  await page.close()
})

test('a pic stands with its words, and what someone holds can be pointed at by itself', { timeout: 60000 }, async () => {
  const source = `<h1>Pics</h1><div class="row"><div id="plan" pic="person map"><strong>Plan</strong>where to go</div><div class="box" id="shop" pic="customer" sign="3 left"><strong>Shop</strong></div></div><p pic="key">a key</p><tb-link from="plan" to="shop"></tb-link>`
  talkboard.store.show('pics', { source, title: 'Pics' })
  for (const screen of Object.values(SCREENS)) {
    const page = await browser.newPage({ ...screen })
    await page.goto(`${base}/pics`)
    const frame = await (await page.waitForSelector('iframe')).contentFrame()
    await frame.waitForSelector('html[data-ready]', { state: 'attached' })
    const seen = await frame.evaluate(() => {
      const { problems, objects } = globalThis.talkboardCheck()
      const middle = (el) => (({ x, y, width, height }) => document.elementFromPoint(x + width / 2, y + height / 2)?.closest('[data-tb]').dataset.tb)(el.getBoundingClientRect())
      return { problems, objects: objects.map((o) => `${o.key} ${o.label}`), map: middle(document.getElementById('plan.map')), words: middle(document.querySelector('#plan > strong')) }
    })
    assert.deepEqual(seen, { problems: [], objects: ['~Pics Pics', '#plan Plan', '#plan.map map', '#shop Shop', '#shop.sign 3 left', '~a key a key', '#plan>shop Plan → Shop'], map: '#plan.map', words: '#plan' })
    await page.close()
  }
})

test('what happens on the way shows on the arrow, and the arrow can still be pointed at', { timeout: 60000 }, async () => {
  const pair = (n, link) => `<div class="row"><div pic="server" id="a${n}">A${n}</div><div pic="robot" id="b${n}">B${n}</div></div><tb-link from="a${n}" to="b${n}" ${link}></tb-link>`
  const source = `<h1>Shapes</h1>${pair(1, 'does="lost" carry="letter"')}${pair(2, 'does="reply"')}${pair(3, 'does="oops" flow="9"')}<div pic="customer" id="c"><tb-say>Where is it?</tb-say><strong>Aya</strong></div><div pic="person" id="n" count="3/10">3 of 10</div><div pic="person" id="m" count="many">many</div>`
  talkboard.store.show('shapes', { source, title: 'Shapes' })
  for (const screen of Object.values(SCREENS)) {
    const page = await browser.newPage({ ...screen })
    await page.goto(`${base}/shapes`)
    const frame = await (await page.waitForSelector('iframe')).contentFrame()
    await frame.waitForSelector('html[data-ready]', { state: 'attached' })
    const seen = await frame.evaluate(() => {
      const { problems, objects } = globalThis.talkboardCheck()
      const rect = (q) => document.querySelector(q).getBoundingClientRect()
      return {
        problems: problems.map((p) => p.message.slice(0, 40)), keys: objects.map((o) => o.key).filter((k) => k.includes('>')).sort(),
        marks: document.querySelectorAll('#tb-lines .mark').length, back: document.querySelectorAll('#tb-lines .back').length, carried: document.querySelectorAll('.tb-label > .tb-pic').length,
        people: document.querySelectorAll('#n .tb-pic').length, faint: document.querySelectorAll('#n .faint').length,
        beside: rect('#c > tb-say').left > rect('#c > .tb-pic').right, under: rect('#c > strong').top >= rect('#c > tb-say').bottom,
      }
    })
    assert.deepEqual(seen.problems.sort(), ['Arrow a3>b3: does="oops" is not known. U', 'Arrow a3>b3: flow goes from 1 to 5', 'count="many": write how many, "7" or "3/'])
    assert.deepEqual({ ...seen, problems: 0 }, { problems: 0, keys: ['a1>b1', 'a2>b2', 'a3>b3'].map((k) => `#${k}`), marks: 1, back: 2, carried: 1, people: 10, faint: 7, beside: true, under: true })
    await page.close()
  }
})

// On a phone the words of b reach into c, so c goes on below it and not back up.
test('a schedule: no two chevrons or their words touch, and each stands under its months', { timeout: 60000 }, async () => {
  const source = `<h1>Plan</h1><tb-lanes arrows ticks="Apr May Jun Jul" style="--span: 16"><div><b>Test</b><span id="a" style="--from: 0; --to: 5">try it in the office</span><span id="b" style="--from: 4; --to: 8">customers try it</span><span id="c" style="--from: 8; --to: 16">c</span></div><div><b>Open</b><span id="d" style="--from: 15; --to: 16">open to everyone</span></div></tb-lanes>`
  talkboard.store.show('schedule', { source, title: 'Plan' })
  for (const [name, screen] of Object.entries(SCREENS)) {
    const page = await browser.newPage({ ...screen })
    await page.goto(`${base}/schedule`)
    const frame = await (await page.waitForSelector('iframe')).contentFrame()
    await frame.waitForSelector('html[data-ready]', { state: 'attached' })
    const seen = await frame.evaluate(() => {
      const { problems, objects } = globalThis.talkboardCheck(), rect = (q) => document.querySelector(q).getBoundingClientRect()
      const ticks = [...document.querySelectorAll('.tb-ticks > :not(:first-child)')].map((el) => el.getBoundingClientRect().left)
      return {
        problems, keys: objects.map((o) => o.key), under: rect('#b').top >= rect('#a').bottom, c: Math.abs(rect('#c').top - rect('#a').top) < 1 ? 'first row' : rect('#c').top >= rect('#b').bottom ? 'below b' : 'above b',
        june: Math.abs(rect('#c').left - ticks[2]) < 2, inside: rect('#d > .tb-words').right <= rect('tb-lanes').right + 1, short: document.getElementById('d').classList.contains('tb-short'),
      }
    })
    assert.deepEqual(seen, { problems: [], keys: ['~Plan', '#a', '#b', '#c', '#d'], under: true, c: name === 'phone' ? 'below b' : 'first row', june: true, inside: true, short: true })
    await page.close()
  }
})

test('a schedule: weeks under the months, a line for today, a diamond on its day', { timeout: 60000 }, async () => {
  const source = `<h1>Plan</h1><tb-lanes arrows ticks="Apr(1w 2w 3w 4w) May(1w 2w 3w 4w 5w) Jun(1w 2w 3w 4w)" now="5.5 today"><div><b>Plan</b><span id="spec" style="--from: 2; --to: 4">decide</span><span id="ok" style="--at: 4">agreed</span></div><div><b>Open</b><span id="end" data-tone="red" style="--at: 13">deadline</span></div></tb-lanes>`
  talkboard.store.show('weeks', { source, title: 'Plan' })
  talkboard.store.show('weeks-wrong', { source: source.replace('5.5 today', '14'), title: 'Plan' })
  for (const screen of Object.values(SCREENS)) {
    const page = await browser.newPage({ ...screen }), open = async (slug) => {
      await page.goto(`${base}/${slug}`)
      const frame = await (await page.waitForSelector('iframe')).contentFrame()
      await frame.waitForSelector('html[data-ready]', { state: 'attached' })
      return frame
    }
    const seen = await (await open('weeks')).evaluate(() => {
      const rect = (q) => document.querySelector(q).getBoundingClientRect(), weeks = [...document.querySelectorAll('.tb-fine')].map((el) => el.getBoundingClientRect())
      const near = (a, b) => Math.abs(a - b) < 2, middle = (r) => (r.left + r.right) / 2
      return {
        problems: globalThis.talkboardCheck().problems, weeks: document.querySelectorAll('.tb-fine').length, text: document.querySelector('.tb-fine').textContent,
        may: near(rect('.tb-ticks > :not(.tb-fine):nth-child(7)').left, weeks[4].left), today: near(rect('.tb-now').left, (weeks[5].left + weeks[5].right) / 2),
        work: near(rect('#spec').left, weeks[2].left), day: near(middle(rect('#ok')), weeks[4].left), end: near(middle(rect('#end')), weeks[12].right),
        left: rect('#end > .tb-words').right <= rect('#end').left, below: rect('.tb-now').top >= weeks[0].bottom,
        under: rect('#ok').top >= rect('#spec').bottom, name: rect('.tb-now > span').bottom <= rect('tb-lanes').bottom + 1,
      }
    })
    assert.deepEqual(seen, { problems: [], weeks: 13, text: '1w', may: true, today: true, work: true, day: true, end: true, left: true, below: true, under: true, name: true })
    const wrong = await (await open('weeks-wrong')).evaluate(() => globalThis.talkboardCheck().problems)
    assert.equal(wrong.length, 1)
    assert.match(JSON.stringify(wrong), /from 0 to 13/)
    await page.close()
  }
})

test('work that starts or ends inside a week is drawn there, and two that meet stay in one row', { timeout: 60000 }, async () => {
  const work = (id, from, to) => `<span id="${id}" style="--from: ${from}; --to: ${to}">${id}</span>`
  const source = `<h1>Plan</h1><tb-lanes id="weeks" arrows ticks="Apr(1w 2w 3w 4w) May(1w 2w 3w 4w 5w) Jun(1w 2w 3w 4w)"><div><b>Till</b>${work('old', 0.5, 9.4)}<span id="stop" style="--at: 9.4">stop</span></div><div><b>Shop</b><span id="open" style="--at: 0.4">open</span>${work('new', 3, 6)}</div></tb-lanes><tb-lanes id="hours" style="--span: 7.5"><div><b>Bar</b>${work('a', 0, 2.5)}${work('b', 2.5, 5)}${work('c', 5.25, 7.5)}</div></tb-lanes>`
  talkboard.store.show('fractions', { source, title: 'Plan' })
  for (const screen of Object.values(SCREENS)) {
    const page = await browser.newPage({ ...screen })
    await page.goto(`${base}/fractions`)
    const frame = await (await page.waitForSelector('iframe')).contentFrame()
    await frame.waitForSelector('html[data-ready]', { state: 'attached' })
    const { problems, off, row } = await frame.evaluate(() => {
      const rect = (id) => document.getElementById(id).getBoundingClientRect(), name = 72 // 4.5em
      const off = (lanes, span, places) => Object.entries(places).filter(([id, places]) => {
        const { left, width } = rect(lanes), r = rect(id), unit = (width - name) / span, drawn = places.length === 2 ? [r.left, r.right] : [(r.left + r.right) / 2]
        return places.some((x, i) => Math.abs(drawn[i] - (left + name + x * unit)) > 1.5)
      }).map(([id]) => id)
      return {
        problems: globalThis.talkboardCheck().problems, row: rect('a').top === rect('b').top,
        off: [...off('weeks', 13, { old: [0.5, 9.4], stop: [9.4], open: [0.4], new: [3, 6] }), ...off('hours', 7.5, { a: [0, 2.5], b: [2.5, 5], c: [5.25, 7.5] })],
      }
    })
    assert.deepEqual({ problems, off, row }, { problems: [], off: [], row: true })
    await page.close()
  }
})

test('the check names work that cannot be drawn where its numbers say, and is quiet once that is mended', { timeout: 60000 }, async () => {
  const lanes = (attributes, style) => `<tb-lanes ${attributes}><div><b>Till</b><span style="${style}">new till</span></div></tb-lanes>`
  const cases = [
    [lanes('style="--span: 12"', '--from: 8; --to: 3'), /"new till" goes from 8 to 3\. --to must be more than --from/, lanes('style="--span: 12"', '--from: 3; --to: 8')],
    [lanes('style="--span: 12"', '--from: 8; --to: 16'), /"new till" goes from 8 to 16, but the axis goes from 0 to 12/, lanes('style="--span: 16"', '--from: 8; --to: 16')],
    [lanes('arrows ticks="Apr May Jun"', '--at: 7'), /"new till" is at 7, but the axis goes from 0 to 3.* with --span/, lanes('arrows ticks="Apr May Jun" style="--span: 12"', '--at: 7')],
    [lanes('style="--span: 12"', '--at: 16'), /"new till" is at 16, but the axis goes from 0 to 12/, lanes('style="--span: 16"', '--at: 16')],
    [lanes('style="--span: 12"', '--from: 2w; --to: 4w'), /"new till" needs --from and --to, as plain numbers/, lanes('style="--span: 12"', '--from: 2; --to: 4')],
    [lanes('style="--span: 12"', '--from: calc(1 + 1.5); --to: 4'), /"new till" needs --from and --to, as plain numbers/, lanes('style="--span: 12"', '--from: 2.5; --to: 4')],
    [lanes('style="--span: 12"', '--at: 2w'), /"new till" has --at: 2w\. Write a plain number/, lanes('style="--span: 12"', '--at: 2')],
    [lanes('style="--span: 12"', '--at: 8; grid-column: 10 / span 2'), /"new till" has --at: 8, but stands where its own grid-column or position puts it/, lanes('style="--span: 12"', '--at: 8')],
    [lanes('arrows style="--span: 12"', '--at: 2w'), /"new till" has --at: 2w\. Write a plain number/, lanes('arrows style="--span: 12"', '--at: 2')],
  ]
  const page = await browser.newPage({ ...SCREENS.pc })
  const said = async (slug, source) => {
    talkboard.store.show(slug, { source: `<h1>Plan</h1>${source}`, title: 'Plan' })
    await page.goto(`${base}/frame/${slug}/1`)
    await page.waitForSelector('html[data-ready]', { state: 'attached' })
    return page.evaluate(() => globalThis.talkboardCheck().problems.map((p) => p.message))
  }
  for (const [i, [wrong, expected, mended]] of cases.entries()) {
    const messages = await said(`misplaced-${i}`, wrong)
    assert.equal(messages.length, 1, `${wrong} gives ${JSON.stringify(messages)}`)
    assert.match(messages[0], expected)
    assert.deepEqual(await said(`mended-${i}`, mended), [])
  }
  await page.close()
})

test('the check names work with its own grid-column in a lane with a fraction, and only there', { timeout: 60000 }, async () => {
  const lane = (to, style) => `<h1>Plan</h1><tb-lanes style="--span: 12"><div><b>Till</b><span style="--from: 0; --to: ${to}">old till</span><span id="new" style="${style}">new till</span></div></tb-lanes>`
  const page = await browser.newPage({ ...SCREENS.pc })
  const drawn = async (slug, source) => {
    talkboard.store.show(slug, { source, title: 'Plan' })
    await page.goto(`${base}/frame/${slug}/1`)
    await page.waitForSelector('html[data-ready]', { state: 'attached' })
    return page.evaluate(() => {
      const { left, width } = document.querySelector('tb-lanes').getBoundingClientRect(), r = document.getElementById('new').getBoundingClientRect(), week = (x) => Math.round(((x - left - 72) / (width - 72)) * 120) / 10 // 72px: the name, 4.5em
      return { weeks: [week(r.left), week(r.right)], problems: globalThis.talkboardCheck().problems.map((p) => p.message) }
    })
  }
  assert.deepEqual(await drawn('own-whole', lane(2, 'grid-column: 6 / 9')), { weeks: [4, 7], problems: [] })
  const { problems } = await drawn('own-fraction', lane(2.5, 'grid-column: 6 / 9'))
  assert.equal(problems.length, 1, `gives ${JSON.stringify(problems)}`)
  assert.match(problems[0], /"new till" has its own grid-column.* Write --from and --to instead/)
  assert.deepEqual(await drawn('own-mended', lane(2.5, '--from: 4; --to: 7')), { weeks: [4, 7], problems: [] })
  await page.close()
})

test('slides keep their layout on every screen, and can be pointed at', { timeout: 60000 }, async () => {
  const slide = (id, name, inside) => `<tb-slide id="${id}" ${name ? `name="${name}"` : ''}><h2>Less is built twice</h2>${inside}</tb-slide>`
  const source = slide('a', 'A  a scene', '<div class="row"><div id="late" pic="woman angry"><strong>late</strong></div><div id="early" pic="woman point"><strong>early</strong></div></div>') + slide('b', '', '<div><div class="box" style="height: 520px">too much</div></div>') + slide('c', '', '<div><div style="width: 900px">wide</div></div>')
  assert.equal(talkboard.store.show('slides', { source, title: 'Slides' }).versions[0].slides, true)
  talkboard.store.comment('slides', [{ key: '#a', label: 'A', text: 'this one' }])
  const seen = []
  for (const screen of [...Object.values(SCREENS), { ...SCREENS.phone, colorScheme: 'dark' }]) {
    const page = await browser.newPage({ ...screen })
    await page.goto(`${base}/slides`)
    const handle = await page.waitForSelector('iframe'), frame = await handle.contentFrame()
    await frame.waitForSelector('.tb-pin')
    const at = await handle.boundingBox(), { width } = screen.viewport
    assert.ok(Math.abs(at.width - width) < 2, `the frame fills the ${width}px screen`)
    seen.push(await frame.evaluate(() => {
      const s = document.querySelector('#a').getBoundingClientRect(), rel = (q) => { const r = document.querySelector(q).getBoundingClientRect(); return [r.x - s.x, r.y - s.y, r.width, r.height].map(Math.round) }
      return { size: [s.width, s.height], late: rel('#late'), early: rel('#early'), paper: getComputedStyle(document.querySelector('#a')).backgroundColor, problems: globalThis.talkboardCheck().problems.map((p) => p.kind + ' ' + p.message) }
    }))
    // Playwright gives places inside a scaled frame as if it were not scaled.
    const place = (q) => frame.evaluate((q) => { const r = document.querySelector(q).getBoundingClientRect(); return { x: r.x / innerWidth, y: r.y / innerWidth, w: r.width / innerWidth } }, q)
    const pin = await place('.tb-pin'), early = await place('#early')
    assert.ok(pin.w * width > 27, `the pin is ${pin.w * width}px wide on the screen`)
    assert.ok(pin.x + pin.w <= 1)
    await page.mouse.click(at.x + (early.x + early.w / 2) * width, at.y + early.y * width + 20)
    await page.waitForSelector('aside h2:text("early")')
    await page.close()
  }
  assert.deepEqual(seen[1], seen[0])
  assert.deepEqual(seen[2], seen[0])
  assert.deepEqual([seen[0].size, seen[0].paper], [[960, 540], 'rgb(255, 255, 255)'])
  assert.equal(seen[0].problems.length, 2)
  assert.match(seen[0].problems.join(), /slide "Less is built twice" goes \d+px past its edge.*too wide for its margins|too wide for its margins.*goes \d+px past/)
})

test('a long name of a draft stays off the slide before it', { timeout: 60000 }, async () => {
  const slide = (id, name) => `<tb-slide id="${id}" name="${name}"><h2>Parcels wait at the shop</h2><p>x</p><small>Source: made up</small></tb-slide>`
  talkboard.store.show('names', { source: slide('a', 'A  short') + slide('b', `B  ${'how long each parcel waits at the shop '.repeat(3)}`) + slide('c', 'C  short'), title: 'Names' })
  const page = await browser.newPage()
  await page.goto(`${base}/names`)
  const frame = await (await page.waitForSelector('iframe')).contentFrame()
  await frame.waitForSelector('html[data-ready]', { state: 'attached' })
  // From the end of the slide before to the top of the name, which stands 8px above its slide.
  const [long, short] = await frame.evaluate(() => ['#b', '#c'].map((q) => {
    const el = document.querySelector(q)
    return el.getBoundingClientRect().top - el.previousElementSibling.getBoundingClientRect().bottom - 8 - parseFloat(getComputedStyle(el, '::before').height)
  }))
  assert.ok(long >= 16 && short >= 16, `the names start ${long}px and ${short}px below the slide before`)
  await page.close()
})

test('every device shows the same typeface, in bold as well, and the list of boards does without it', { timeout: 60000 }, async () => {
  talkboard.store.show('type', { source: '<h1>図 Order</h1><p id="p">図 Order…</p><pre class="mermaid">flowchart LR\n a[注文を受ける] --> b[Ship]</pre>', title: 'Type' })
  const page = await browser.newPage(SCREENS.phone)
  const loaded = async (path) => {
    await page.goto(base + path)
    await page.waitForSelector('html[data-ready]', { state: 'attached' })
    return page.evaluate(() => [...new Set([...document.fonts].filter((f) => f.status === 'loaded').map((f) => `${f.family.replace(/"/g, '')} ${f.weight}`))].sort())
  }
  assert.deepEqual(await loaded('/frame/type/1'), ['talkboard 400', 'talkboard 700', 'talkboard letters 400', 'talkboard letters 700'])
  assert.equal(await page.locator('.mermaid svg').count(), 1)
  assert.deepEqual(await loaded('/frame/type/1?small'), [])
  await page.close()
})

test('what is undecided or unchecked looks it, and the check does not trip over that', { timeout: 60000 }, async () => {
  const boxes = (lang) => `<h1>${lang}</h1><div class="row"><div class="box" id="a">A</div><div class="box" id="b" data-state="undecided">B</div><div class="db" id="c" data-state="unchecked">C</div></div><tb-link from="a" to="b"></tb-link><tb-link from="a" to="c" data-tone="red"></tb-link>`
  for (const [slug, title] of [['state-en', 'Orders'], ['state-ja', 'ちゅうもん']]) {
    talkboard.store.show(slug, { source: boxes(title), title })
    const page = await browser.newPage({ ...SCREENS.pc })
    await page.goto(`${base}/${slug}`)
    const frame = await (await page.waitForSelector('iframe')).contentFrame()
    await frame.waitForSelector('html[data-ready]', { state: 'attached' })
    const seen = await frame.evaluate(() => ({
      word: getComputedStyle(document.querySelector('#c'), '::after').content,
      wires: Object.fromEntries([...document.querySelectorAll('path.wire')].map((w) => [w.dataset.wire, w.dataset.state ?? w.dataset.tone])),
      problems: globalThis.talkboardCheck().problems,
    }))
    assert.deepEqual(seen, { word: '"not checked"', wires: { 'a>b': 'undecided', 'a>c': 'red' }, problems: [] })
    await page.close()
  }
})

test('a chart of days marks the first of the month, whatever width the words have', { timeout: 60000 }, async () => {
  const days = Array.from({ length: 60 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i * 3)).toISOString().slice(0, 10)).concat(['2026-02-01', '2026-03-01', '2026-05-01', '2026-06-01']).sort()
  talkboard.store.show('days', { source: `<html lang="en"><tb-chart id="d" type="line" title="Days">\nday,visits\n${[...new Set(days)].map((d, i) => `${d},${i + 10}`).join('\n')}\n</tb-chart>`, title: 'Days' })
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } })
  await page.goto(`${base}/days`)
  const frame = await (await page.waitForSelector('iframe')).contentFrame()
  await frame.waitForSelector('html[data-ready]', { state: 'attached' })
  const words = await frame.evaluate(() => [...document.querySelectorAll('#d svg text')].map((t) => t.textContent).filter((t) => /^[A-Z][a-z]{2} \d+$/.test(t)))
  assert.ok(words.length > 3, words.join())
  assert.deepEqual(words.slice(0, -1).filter((w) => !w.endsWith(' 1')), [], words.join())
  await page.close()
})

test('every chart draws from its CSV, each bar and dot can be pointed at, and a new number shows as changed', { timeout: 60000 }, async () => {
  const months = ['2026-01', '2026-02', '2026-03', '2026-04'], wide = 'month,Tea,Milk,Juice\n' + months.map((m, i) => `${m},${3 + i},${8 - i},${5 + (i % 2)}`).join('\n')
  const spread = 'shop,min\n' + [10, 11, 11, 12, 13, 14, 40].map((v) => `Tokyo,${v}\nOsaka,${v / 2}`).join('\n')
  const csv = {
    box: spread, violin: spread, error: 'shop,mean,low,high\nTokyo,5,2,8\nOsaka,1,-2,4',
    calendar: 'day,km\n2026-04-01,3\n2026-04-02,0\n2026-05-09,7', sankey: 'from,to,people\nSearch,Shop,30\nAds,Shop,20\nShop,Order,12\nShop,Gone,38', treemap: 'group,item,cost\nHome,Rent,90\nHome,Power,20\nFood,Rice,30',
    scatter: 'who,x,y,size\nA,1,2,3\nB,3,5,9\nC,8,4,1', swarm: 'who,min,where\nA,10,in\nB,11,in\nC,10,out\nD,30,out', histogram: 'min\n1\n2\n2\n3\n9', ridge: 'month,t\nJan,1\nJan,2\nJan,3\nJul,20\nJul,22\nJul,25', waterfall: 'what,sum\nStart,100\nSales,40\nRent,-60\nEnd,=',
  }
  const { names } = await browser.newPage().then(async (p) => { await p.goto(`${base}/assets/board.css`); const names = await p.evaluate(() => import('/assets/charts.js').then((m) => m.names)); await p.close(); return { names } })
  const charts = names.map((type) => `<tb-chart type="${type}" title="A ${type}" sub="cups">\n${csv[type] ?? wide}\n</tb-chart>`).join('')
  const source = (tokyo) => `<tb-chart id="shops" type="bars" title="Tokyo sells most" focus="Tokyo" unit="%" line="20 goal">\nshop,share\nTokyo,${tokyo}\nOsaka,31\nKobe,-4\n<tb-note at="Osaka">new &amp; <b>big</b></tb-note></tb-chart>${charts}`
  talkboard.store.show('charts', { source: source(42), title: 'Charts' })
  for (const screen of Object.values(SCREENS)) {
    const page = await browser.newPage({ ...screen })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(`${base}/charts`)
    const frame = await (await page.waitForSelector('iframe')).contentFrame()
    await frame.waitForSelector('html[data-ready]', { state: 'attached' })
    const { problems, drawn } = await frame.evaluate(() => ({ problems: globalThis.talkboardCheck().problems.map((p) => p.message), drawn: [...document.querySelectorAll('tb-chart')].map((c) => [c.getAttribute('type'), c.querySelectorAll('[data-mark]').length, c.querySelectorAll('svg').length, /NaN|undefined|Infinity/.test(c.innerHTML), c.querySelector('svg').getBoundingClientRect().right <= innerWidth]) }))
    assert.deepEqual(problems, [])
    for (const [type, marks, svgs, broken, inside] of drawn) assert.ok(marks && svgs === 1 && !broken && inside, `${type}: ${marks} marks, ${svgs} svg, broken: ${broken}, inside: ${inside}`)
    await frame.locator('[data-tb="#shops/Tokyo"] path').click()
    await page.waitForSelector('aside h2:text("Tokyo: 42%")')
    assert.deepEqual(errors, [])
    await page.close()
  }

  const page = await browser.newPage(SCREENS.pc)
  talkboard.store.show('charts', { source: source(43) })
  await page.goto(`${base}/charts`)
  const frame = await (await page.waitForSelector('iframe')).contentFrame()
  await frame.waitForSelector('html[data-ready]', { state: 'attached' })
  await page.getByRole('button', { name: /See changes/ }).click()
  await frame.waitForSelector('.tb-changed')
  assert.deepEqual(await frame.evaluate(() => [...document.querySelectorAll('.tb-changed')].map((el) => el.dataset.tb)), ['#shops/Tokyo'])
  // A new chart, or one of another kind, is one change, however many marks it has.
  talkboard.store.show('charts', { source: source(43).replace('type="bars" title="Tokyo', 'type="columns" title="Tokyo') + '<tb-chart id="new" type="bars" title="New">\nx,y\na,1\nb,2</tb-chart>' })
  await page.goto(`${base}/charts`)
  await page.getByRole('button', { name: 'See changes 2' }).waitFor()
  // Drawn again for the new width, not shrunk.
  await page.setViewportSize({ width: 700, height: 800 })
  const again = await (await page.waitForSelector('iframe')).contentFrame()
  await again.waitForFunction(() => document.querySelector('#shops svg')?.clientWidth < 700)
  assert.equal(await again.evaluate(() => document.querySelectorAll('#shops svg').length), 1)
  await page.close()
})

test('the page says an agent is waiting only while one is', { timeout: 180000 }, async () => {
  talkboard.store.show('left', { source: V1, title: 'Left' })
  const wait = (seconds, board = '&board=left') => fetch(`${base}/api/wait?seconds=${seconds}${board}`).then((r) => r.json())
  talkboard.store.markRead(talkboard.store.unread([])) // what other tests left unread would end a wait for any board
  const page = await browser.newPage({ ...SCREENS.phone, locale: 'en-US' })
  page.setDefaultTimeout(5000)
  await page.goto(`${base}/left`)
  await page.frameLocator('iframe').locator('[data-tb="#api"]').click()
  const says = async (words, seconds = 8) => {
    const status = page.locator('aside .status'), end = Date.now() + seconds * 1000
    while (await status.innerText() !== words && Date.now() < end) await page.waitForTimeout(100)
    assert.equal(await status.innerText(), words)
  }
  const AWAY = 'Your agent is away and will read this when it is back', HERE = 'Your agent is waiting'
  await says(AWAY)

  // It gives up after a while, whether it waited for this board or for any.
  for (const board of ['&board=left', '']) {
    const waited = wait(1, board)
    await says(HERE)
    assert.deepEqual((await waited).threads, [])
    await says(AWAY, 30)
  }

  // It asks again and again, at once or after some thought: the page does not waver in between.
  const seen = []
  await page.exposeFunction('heard', (text) => seen.push(text))
  const first = wait(1)
  await says(HERE)
  await page.locator('aside .status').evaluate((el) => new MutationObserver(() => window.heard(el.textContent)).observe(el, { childList: true, characterData: true, subtree: true }))
  await first
  for (let i = 0; i < 5; i++) await wait(1)
  await page.waitForTimeout(8000)
  const last = wait(20)
  await page.waitForTimeout(200)
  assert.deepEqual(seen, [])

  // It leaves with a comment to work on: the page says so at once, though the wait before this one ended a moment ago.
  await page.getByLabel('Comment').last().fill('Does it check the stock?')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  assert.equal((await last).threads.length, 1)
  await says('Your agent has read your comments')
  await page.close()
})

for (const [name, screen] of Object.entries(SCREENS)) test(`the page of a damaged board does not blame the connection on a ${name}`, { timeout: 60000 }, async () => {
  const slug = `damaged-${name}`
  talkboard.store.show(slug, { source: V1 })
  writeFileSync(join(talkboard.store.dir, slug, 'board.json'), '')
  const page = await browser.newPage({ ...screen, locale: 'en-US' })
  await page.goto(`${base}/${slug}`)
  const problem = page.locator('.problem', { hasText: /\w/ })
  await problem.waitFor()
  if (shots) await page.screenshot({ path: join(shots, `${name}-damaged.png`) })
  assert.equal(await problem.innerText(), 'The server cannot read the record of this board. Ask your agent to run talkboard list, which says how to mend it')
  await page.close()
  rmSync(join(talkboard.store.dir, slug), { recursive: true })
})
