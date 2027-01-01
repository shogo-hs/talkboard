// A finger on a phone: the click a browser makes of a tap can land elsewhere in a sandboxed frame, and what was touched must still answer.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright-core'
import { findBrowser, SCREENS } from '../src/look.js'
import { createTalkboard } from '../src/server.js'

let dir, talkboard, base, browser
const shelves = (n) => Array.from({ length: n }, (_, i) => `<div class="box" id="s${i + 1}">Shelf ${i + 1}</div>`).join('')
const BOARD = `<h1>Library</h1>${shelves(5)}<p><a href="https://example.com/">Opening hours</a></p><details><summary>More</summary><p>Closed on Monday.</p></details><div style="height: 1500px"></div>`
const SLIDE = `<tb-slide><h1>Library</h1><div class="row">${shelves(3)}</div><div class="box" id="desk">Desk</div></tb-slide>`

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'talkboard-touch-'))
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

async function open(slug, source) {
  talkboard.store.show(slug, { source, title: 'Library' })
  const page = await browser.newPage({ ...SCREENS.phone, locale: 'en-US' })
  page.setDefaultTimeout(5000)
  await page.goto(`${base}/${slug}`)
  const board = page.frameLocator('iframe')
  await board.locator('html[data-ready]').waitFor({ state: 'attached' })
  await page.waitForTimeout(200) // the page tells the board its scale
  /** The middle of a thing on the screen; a frame that is shrunk needs its scale. */
  const middle = async (selector) => {
    const inside = await board.locator(selector).first().evaluate((el) => { const r = el.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })
    const { x, y, scale } = await page.locator('iframe').evaluate((el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, scale: r.width / el.offsetWidth } })
    return [x + inside[0] * scale, y + inside[1] * scale]
  }
  const tap = async (selector) => {
    await page.touchscreen.tap(...(await middle(selector)))
    await page.waitForTimeout(300)
  }
  /** What the panel is about, and closes it. */
  const about = async () => {
    const title = page.locator('aside h2').first()
    if (!(await title.count())) return null
    const text = await title.innerText()
    await page.getByRole('button', { name: 'Close' }).click()
    await page.waitForTimeout(200)
    return text
  }
  return { page, board, middle, tap, about }
}

test('a tap opens the comments of what the finger touched, on a board and on a slide that is shrunk', { timeout: 60000 }, async () => {
  for (const [slug, source, ids] of [['board', BOARD, ['s1', 's3', 's5']], ['slide', SLIDE, ['s1', 's3', 'desk']]]) {
    const { page, tap, about } = await open(slug, source)
    const got = []
    for (const id of ids) {
      await tap(`#${id}`)
      got.push(await about())
    }
    assert.deepEqual(got, ids.map((id) => (id === 'desk' ? 'Desk' : `Shelf ${id[1]}`)), slug)
    await page.close()
  }
})

test('a tap on a mark, a link and a fold reaches them, once', { timeout: 60000 }, async () => {
  const { page, board, tap, about } = await open('marks', BOARD)
  talkboard.store.comment('marks', [{ key: '#s4', label: 'Shelf 4', text: 'Which books?', version: 1 }])
  await page.reload()
  await board.locator('.tb-pin').waitFor()
  await tap('.tb-pin')
  assert.equal(await about(), 'Shelf 4')
  await tap('summary')
  assert.equal(await board.locator('details').evaluate((el) => el.open), true)
  await page.context().route('https://example.com/', (route) => route.fulfill({ body: 'hours' }))
  const opened = []
  page.context().on('page', (p) => opened.push(p))
  await tap('a[href]')
  await page.waitForTimeout(500)
  assert.equal(opened.length, 1)
  assert.equal(await about(), null)
  await page.close()
})

test('a finger that scrolls opens nothing, a long press nothing else, and the mouse points as before', { timeout: 60000 }, async () => {
  const { page, board, middle, about } = await open('scroll', BOARD)
  const cdp = await page.context().newCDPSession(page)
  const [x, y] = await middle('#s5')
  const touch = (type, at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at === undefined ? [] : [{ x, y: at }] })
  await touch('touchStart', y)
  for (let d = 20; d <= 200; d += 20) await touch('touchMove', y - d)
  await touch('touchEnd')
  await page.waitForTimeout(400)
  assert.ok((await board.locator('html').evaluate((el) => el.scrollTop)) > 100, 'the board scrolled')
  assert.equal(await about(), null)
  // The board glides on after the finger has left, longer on a busy computer, and would carry something else under the finger.
  await board.locator('html').evaluate(async () => {
    for (let still = 0; still < 20; still++) {
      if (scrollY) still = 0
      scrollTo(0, 0)
      await new Promise(requestAnimationFrame)
    }
  })
  await page.waitForTimeout(300)
  assert.equal(await board.locator('html').evaluate((el) => el.scrollTop), 0, 'the board stands still at the top')
  await touch('touchStart', y)
  await page.waitForTimeout(800)
  await touch('touchEnd')
  await page.waitForTimeout(300)
  assert.ok([null, 'Shelf 5'].includes(await about()), 'some browsers make a click of a long press, others do not')
  await board.locator('html').evaluate(() => getSelection().removeAllRanges())
  await page.mouse.click(...(await middle('#s2')))
  await page.waitForTimeout(300)
  assert.equal(await about(), 'Shelf 2')
  await page.close()
})
