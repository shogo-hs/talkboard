// A board as PDF: a page for each slide, or one page, with nothing in it that is not on the board.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { findBrowser, SCREENS } from '../src/look.js'
import { createTalkboard } from '../src/server.js'

const BIN = fileURLToPath(new URL('../bin/talkboard.js', import.meta.url))
let dir, talkboard, base
const run = (...args) => new Promise((done) => execFile(process.execPath, [BIN, ...args], { env: { ...process.env, TALKBOARD_HOME: dir, TALKBOARD_URL: base }, cwd: dir }, (e, out, err) => done({ code: e?.code ?? 0, out, err })))
/** The sizes of the pages, in points. */
const pages = (pdf) => [...pdf.matchAll(/\/Type \/Page\b[^]*?\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map((m) => `${Math.round(m[1])}x${Math.round(m[2])}`)
const printed = async (slug, source) => {
  talkboard.store.show(slug, { source, title: slug })
  const { code, err } = await run('export', slug, `${slug}.pdf`)
  assert.equal(code, 0, err)
  return readFileSync(join(dir, `${slug}.pdf`), 'latin1')
}

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'talkboard-pdf-'))
  talkboard = createTalkboard({ dir })
  await new Promise((r) => talkboard.server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${talkboard.server.address().port}`
})
after(() => {
  talkboard.server.close()
  talkboard.server.closeAllConnections()
  rmSync(dir, { recursive: true, force: true })
})

const SLIDES = `<title>Late parcels</title><tb-slide name="A one road"><h2>Rain</h2><div class="row"><div class="box" id="dry">Dry</div><div class="box" id="wet">Rain</div></div><tb-link from="dry" to="wet">becomes</tb-link></tb-slide>
<p>Between the slides</p><tb-slide><h2>More than fits</h2>${'<p>One line of many</p>'.repeat(40)}<tb-band><div>Kept</div></tb-band></tb-slide><tb-slide><h2>Last</h2></tb-slide>`

test('every slide fills one page of 13.33 x 7.5 inches, also one that holds too much', { timeout: 60000 }, async () => {
  assert.deepEqual(pages(await printed('slides', SLIDES)), Array(3).fill('960x540'))
})

test('a board without slides is one page, however long', { timeout: 60000 }, async () => {
  const [short, ...more] = pages(await printed('short', '<h1>Short</h1><p>One line</p>'))
  assert.match(short, /^960x\d\d\d$/)
  assert.deepEqual(more, [])
  const long = pages(await printed('long', `<h1>Long</h1>${'<p>One line of many</p>'.repeat(900)}`))
  assert.equal(long.length, 1)
  assert.ok(Number(long[0].split('x')[1]) <= 14400, long[0])
})

test('what is around the slides, and the word for a slide in a comment, change no page', { timeout: 60000 }, async () => {
  const two = '<tb-slide><h2>One</h2></tb-slide><svg width="300" height="300"></svg><tb-slide><h2>Two</h2></tb-slide>'
  for (const [name, source] of Object.entries({ wrapped: `<main style="padding: 40px"><section>${two}</section><p>Outside</p></main>`, first: `<svg width="0" height="0"><defs></defs></svg>${two}`, paper: `<style>@page { size: A4; margin: 2cm }</style>${two}` })) assert.deepEqual(pages(await printed(name, source)), ['960x540', '960x540'], name)
  const words = await printed('words', '<h1>No slides</h1><!-- <tb-slide> would fit here --><p title="<tb-slide>">Words</p>')
  assert.match(pages(words)[0], /^960x[1-3]\d\d$/)
  assert.match(words, /\/FontFile2/, 'the words are in it')
})

test('a board without slides stays one page that shows all of it', { timeout: 60000 }, async () => {
  const size = async (name, source) => {
    const [page, ...more] = pages(await printed(name, source))
    assert.deepEqual(more, [], name)
    return page.split('x').map(Number)
  }
  assert.ok((await size('screen', '<div style="min-height: 100vh">A screen</div><p>Below it</p>'))[1] > 600)
  assert.ok((await size('low', '<h1>Low</h1><div style="position: absolute; top: 3000px">Far down</div>'))[1] > 2250)
  await size('breaks', '<style>p { break-before: page }</style><h1>Breaks</h1><p>One</p><p>Two</p>')
  assert.ok((await size('wide', `<h1>Wide</h1><div style="overflow-x: auto"><p style="width: 2400px; max-width: none">The end is far away</p></div>`))[0] >= 1800)
})

test('a PDF holds no place of a photo, runs no script of the board and fetches nothing', { timeout: 60000 }, async () => {
  const asked = [], other = createServer((req, res) => (asked.push(req.url), res.end()))
  await new Promise((r) => other.listen(0, '127.0.0.1', r))
  const away = `http://127.0.0.1:${other.address().port}`, photo = readFileSync(new URL('export.test.js', import.meta.url), 'utf8').match(/ jpeg: '([^']+)'/)[1]
  assert.ok(Buffer.from(photo, 'base64').includes('TAKEN-AT-HOME'))
  const pdf = await printed('photo', `<h1>Photo</h1><img src="data:image/jpeg;base64,${photo}"><img src="${away}/a.png"><script>fetch('${away}/b'); for (const el of document.querySelectorAll('h1')) el.outerHTML = '<div style="height: 9000px">'</script><meta http-equiv="refresh" content="0;url=${away}/c">`)
  other.close()
  assert.ok(/\/Width 24\n\/Height 16\n/.test(pdf), 'the photo is in it')
  for (const word of ['TAKEN-AT-HOME', 'CAMERA-9']) assert.ok(!pdf.includes(word), word)
  assert.deepEqual(asked, [])
  assert.match(pages(pdf)[0], /^960x\d\d\d$/)
})

test('a PDF is written over one of talkboard, and over no other', { timeout: 60000 }, async () => {
  writeFileSync(join(dir, 'mine.pdf'), '%PDF-1.4 mine')
  await printed('again', '<h1>Again</h1>')
  await printed('again', '<h1>Again</h1>')
  const kept = await run('export', 'again', 'mine.pdf')
  assert.equal(kept.code, 1)
  assert.match(kept.err, /exists and is not an exported board/)
  assert.equal(readFileSync(join(dir, 'mine.pdf'), 'utf8'), '%PDF-1.4 mine')
})

test('the Export button saves a PDF, and says what is missing where no browser can draw it', { timeout: 60000 }, async () => {
  talkboard.store.show('button', { source: SLIDES, title: 'Button' })
  const browser = await chromium.launch({ executablePath: findBrowser(), args: ['--disable-gpu'] }), before = process.env.TALKBOARD_BROWSER
  try {
    const page = await browser.newPage(SCREENS.pc), ask = page.getByRole('alertdialog')
    await page.addInitScript(() => { // the browser may run on another machine, and the download with it
      const make = URL.createObjectURL
      URL.createObjectURL = (blob) => make(globalThis.saved = blob)
    })
    await page.goto(`${base}/button`)
    const choose = async () => {
      await page.getByRole('button', { name: 'Export' }).click()
      await page.getByRole('menuitem', { name: 'PDF' }).click()
    }
    process.env.TALKBOARD_BROWSER = join(dir, 'no-browser') // of the server, which runs in this process
    await choose()
    await ask.getByText(/needs Chrome or Chromium/).waitFor()
    const { code, err } = await run('export', 'button', 'none.pdf')
    assert.equal(code, 1)
    assert.match(err, /needs Chrome or Chromium where the server of talkboard runs/)
    assert.ok(!existsSync(join(dir, 'none.pdf')))
    if (before === undefined) delete process.env.TALKBOARD_BROWSER
    else process.env.TALKBOARD_BROWSER = before
    await ask.getByRole('button', { name: 'Try again' }).click()
    await ask.getByText(/One page per slide.*Size: [\d.]+ MB/).waitFor()
    const coming = page.waitForEvent('download')
    await ask.getByRole('button', { name: 'Save file' }).click()
    assert.equal((await coming).suggestedFilename(), 'button.pdf')
    assert.match(await page.evaluate(() => globalThis.saved.slice(0, 5).text()), /^%PDF-/)
  } finally {
    if (before === undefined) delete process.env.TALKBOARD_BROWSER
    else process.env.TALKBOARD_BROWSER = before
    await browser.close()
  }
})
