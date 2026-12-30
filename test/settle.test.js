// What would come out broken settles by itself, and nothing else moves.
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright-core'
import { isSlides } from '../src/frame.js'
import { findBrowser, SCREENS } from '../src/look.js'
import { createTalkboard } from '../src/server.js'

let dir, talkboard, base, browser
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'talkboard-settle-'))
  talkboard = createTalkboard({ dir })
  await new Promise((r) => talkboard.server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${talkboard.server.address().port}`
  browser = await chromium.launch({ executablePath: findBrowser(), args: ['--disable-gpu'] })
})
after(async () => {
  await browser?.close()
  talkboard.server.close()
  talkboard.server.closeAllConnections()
  rmSync(dir, { recursive: true, force: true })
})

async function open(slug, source, screen = SCREENS.pc) {
  if (source) talkboard.store.show(slug, { source, title: slug })
  const page = await browser.newPage(screen)
  await page.goto(`${base}/frame/${slug}/${talkboard.store.get(slug).versions.length}`)
  await page.waitForSelector('html[data-ready]', { state: 'attached' })
  return page
}
const problems = (page) => page.evaluate(() => globalThis.talkboardCheck().problems.map((p) => p.message))
const box = (page, q) => page.locator(q).evaluate((el) => el.getBoundingClientRect().toJSON())
/** What was written on the things of the board to settle them. */
const settled = (page) => page.evaluate(() => [...document.querySelectorAll('#tb-board :is(.row, .row *, .box, .note, .group)')].flatMap((el) => ['--pic', 'flex-wrap', 'flex-shrink', 'min-width', 'margin-left', 'margin-top', 'word-break', 'text-wrap', 'overflow-wrap', 'width'].filter((p) => el.style.getPropertyValue(p)).map((p) => `${el.id || el.className} ${p}`)))

const people = (...names) => names.map((n) => `<div id="${n}" pic="person"><strong>${n}</strong>waits here for the van</div>`).join('')
const chain = (names, label) => names.slice(1).map((n, i) => `<tb-link from="${names[i]}" to="${n}">${label}</tb-link>`).join('')

test('a row joined by arrows stays one line where narrower gaps, words or pictures make it fit', { timeout: 60000 }, async () => {
  const names = ['Ana', 'Ben', 'Cleo', 'Dan', 'Eve']
  const stores = `<div class="row"><div class="col"><div class="box" id="wrong"><strong>Unreadable addresses</strong>are never stored</div></div><div class="box" id="desk"><strong>Counter</strong>checks the address, then the weight</div><div class="db" id="shelf"><strong>Shelf</strong>one place per parcel</div><div class="box" id="van"><strong>Van</strong>takes what waits, brings back the rest</div><div class="box" id="home"><strong>Home</strong>gets the parcel</div></div>${chain(['wrong', 'desk', 'shelf', 'van', 'home'], 'every morning')}`
  const page = await open('line', `<h1>Parcels</h1><div class="row" id="queue">${people(...names)}</div>${chain(names, 'a heavy parcel')}${stores}`)
  for (const ids of [names, ['wrong', 'desk', 'shelf', 'van', 'home']]) {
    const at = await Promise.all(ids.map((n) => box(page, `#${n}`)))
    assert.deepEqual(at.map((r, i) => i > 0 && r.left < at[i - 1].right), ids.map(() => false), `${ids} stand beside each other`)
  }
  // No word was cut in two to get there.
  const cut = await page.evaluate(() => [...document.querySelectorAll('#tb-board .row *')].flatMap((el) => [...el.childNodes].filter((n) => n.nodeType === 3)).flatMap((n) => [...n.data.matchAll(/\S+/g)].filter((m) => {
    const range = document.createRange()
    range.setStart(n, m.index)
    range.setEnd(n, m.index + m[0].length)
    return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1
  }).map((m) => m[0])))
  assert.deepEqual(cut, [])
  assert.deepEqual(await problems(page), [])

  await page.close()

  // Another width starts from the board as it was written.
  const outer = await browser.newPage(SCREENS.pc)
  await outer.goto(`${base}/line`)
  const frame = await (await outer.waitForSelector('iframe')).contentFrame()
  await frame.waitForSelector('html[data-ready]', { state: 'attached' })
  assert.ok((await settled(frame)).length)
  await outer.setViewportSize({ width: 600, height: 800 })
  await frame.waitForFunction(() => !document.querySelector('#Ben').style.marginLeft, null, { timeout: 5000 })
  assert.deepEqual(await settled(frame), [])
  await outer.close()
})

test('people in a part of a row stand beside each other, also next to a chart', { timeout: 60000 }, async () => {
  const cast = (...names) => `<div class="group"><h3>Waiting</h3><div class="cast" id="${names[0]}-cast">${people(...names)}</div></div>`
  const chart = '<tb-chart type="bars" title="Parcels a day">day, parcels\nMon, 3\nTue, 5\nWed, 4</tb-chart>'
  const page = await open('casts', `<h1>Queue</h1><div class="row top">${cast('Finn', 'Gil', 'Hana')}<div class="box">Counter</div><div class="group"><h3>Those who wait outside</h3><div class="cast">${people('Lea', 'Max', 'Nora')}</div></div></div><div class="row">${chart}${cast('Ivy', 'Jon', 'Kim')}</div>`)
  for (const [first, last] of [['Finn', 'Hana'], ['Lea', 'Nora'], ['Ivy', 'Kim']]) {
    const [a, b] = [await box(page, `#${first}`), await box(page, `#${last}`)]
    assert.ok(b.left > a.right && b.top === a.top, `${last} stands beside ${first}`)
  }
  assert.deepEqual(await problems(page), [])
  await page.close()
})

test('boxes, groups and notes written one after the other keep 24px between them, on a phone as well', { timeout: 60000 }, async () => {
  const source = '<h1>Shop</h1><div class="box" id="a">Shelf</div><div class="group" id="b"><h3>Back room</h3>boxes</div><div class="note" id="c">Open on Sunday?</div><div class="note" id="d" style="margin-top: 6px">A distance that was written stays</div>'
  for (const screen of Object.values(SCREENS)) {
    const page = await open('apart', source, screen)
    const [a, b, c, d] = await Promise.all(['#a', '#b', '#c', '#d'].map((q) => box(page, q)))
    assert.deepEqual([b.top - a.bottom, c.top - b.bottom, d.top - c.bottom].map(Math.round), [24, 24, 6])
    await page.close()
  }
})

test('what is not broken is left as it was written, and so is a row that cannot fit', { timeout: 60000 }, async () => {
  const good = `<h1>Shop</h1><div class="row">${people('Ana', 'Ben')}</div>${chain(['Ana', 'Ben'], 'a parcel')}<div class="row">${'<div class="box">A shelf with many things on it</div>'.repeat(6)}</div><div class="cast" style="grid-template-columns: 1fr">${people('Lea', 'Max')}</div>`
  const many = Array.from({ length: 12 }, (_, i) => `n${i}`)
  const page = await open('good', good), full = await open('full', `<h1>Shop</h1><div class="row">${people(...many)}</div>${chain(many, 'a parcel')}`)
  assert.deepEqual([await settled(page), await settled(full)], [[], []])
  assert.match((await problems(full)).join('\n'), /dropped to the next line.*Make two rows/)
  await Promise.all([page.close(), full.close()])
})

test('boards an agent drew in one go, without seeing them, come out whole', { timeout: 180000 }, async () => {
  const from = new URL('./drawn-once/', import.meta.url), found = {}
  for (const file of readdirSync(from)) {
    const source = readFileSync(new URL(file, from), 'utf8')
    talkboard.store.show(file.replace('.html', ''), { source })
    // Slides look the same on every screen.
    await Promise.all(Object.entries(isSlides(source) ? { slides: { viewport: { width: 1000, height: 800 } } } : SCREENS).map(async ([name, screen]) => {
      const page = await open(file.replace('.html', ''), '', screen), said = await problems(page)
      if (said.length) found[`${file} ${name}`] = said
      await page.close()
    }))
  }
  assert.deepEqual(found, {})
})
