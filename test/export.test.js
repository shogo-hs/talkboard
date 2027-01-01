// A board as one file: the same picture, and nothing in it that is not on the board.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { findBrowser, SCREENS } from '../src/look.js'
import { createTalkboard } from '../src/server.js'

const BIN = fileURLToPath(new URL('../bin/talkboard.js', import.meta.url))
let dir, talkboard, base, browser, files, filesAt, served = ''
const run = (args, more) => new Promise((done) => execFile(process.execPath, [BIN, ...args], { env: { ...process.env, TALKBOARD_HOME: dir, TALKBOARD_URL: base, ...more }, cwd: dir }, (e, out, err) => done({ code: e?.code ?? 0, out, err })))
const exported = async (slug, source, title = slug) => {
  talkboard.store.show(slug, { source, title })
  const { code, out, err } = await run(['export', slug])
  assert.equal(code, 0, err)
  return { out, html: readFileSync(join(dir, `${slug}-export.html`), 'utf8') }
}
/** Opens a file where nothing but the file itself can be reached. */
const open = async (html, options = {}) => {
  served = html
  const page = await browser.newPage(options), asked = []
  await page.route('**', (r) => (r.request().url() === filesAt ? r.continue() : (asked.push(r.request().url()), r.abort())))
  await page.goto(filesAt)
  if (options.javaScriptEnabled !== false) await page.locator('html[data-shown=live]').waitFor({ state: 'attached' })
  return { page, asked }
}

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'talkboard-export-'))
  talkboard = createTalkboard({ dir })
  await new Promise((r) => talkboard.server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${talkboard.server.address().port}`
  files = createServer((_, res) => res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(served))
  await new Promise((r) => files.listen(0, '127.0.0.1', r))
  filesAt = `http://127.0.0.1:${files.address().port}/`
  browser = await chromium.launch({ executablePath: findBrowser(), args: ['--disable-gpu'] })
})
after(async () => {
  await browser?.close()
  for (const s of [talkboard.server, files]) (s.close(), s.closeAllConnections())
  rmSync(dir, { recursive: true, force: true })
})

const BOARD = `<h1>A parcel finds nobody at home</h1>
<div class="row"><div class="box" id="shop" icon="truck"><strong>The shop</strong>sends it at 9:00 &rarr; noon</div><div id="aya" pic="woman faint"><strong>Aya</strong>is out</div><div class="db" id="log">配達の記録</div></div>
<tb-link from="shop" to="aya" does="lost" carry="letter">a note</tb-link><tb-link from="shop" to="log">writes</tb-link>
<tb-chart type="bars" title="Parcels a day" focus="Tue">day,parcels\nMon,12\nTue,30\nWed,18</tb-chart>
<pre class="mermaid">flowchart LR\n  a[Van] --> b[Door]</pre>`
const SLIDES = '<title>Late parcels</title><tb-slide id="rain"><h2>On rainy days a parcel takes twice as long</h2><div class="row"><div class="box" id="dry">Dry: 1 day</div><div class="box" id="wet">Rain: 2 days</div></div><tb-link from="dry" to="wet">becomes</tb-link></tb-slide>'

/** Paints all of a drawing anew. Where the browser painted it bit by bit as it loaded, a rounded corner can differ by 1 in 255 from one that was painted at once. */
const repaint = async () => {
  const { style } = document.documentElement, frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
  style.visibility = 'hidden'
  await frames()
  style.visibility = ''
  await frames()
}

test('an exported file looks the same as the page, on a pc and on a phone', { timeout: 180000 }, async () => {
  for (const [slug, source] of Object.entries({ parcel: BOARD, rain: SLIDES })) {
    const { html } = await exported(slug, source)
    for (const [name, screen] of Object.entries(SCREENS)) for (const colorScheme of ['light', 'dark']) {
      const page = await browser.newPage({ ...screen, colorScheme })
      await page.goto(`${base}/${slug}`)
      await page.frameLocator('.stage iframe').locator('html[data-ready]').waitFor({ state: 'attached' })
      const stage = page.locator('.stage'), { width, height } = await stage.boundingBox()
      const { page: file, asked } = await open(html, { ...screen, colorScheme, viewport: { width, height } })
      let same = false
      for (let i = 0; i < 10 && !same; i++) { // the page settles for a moment after it is ready
        await file.waitForTimeout(300)
        for (const p of [page, file]) await p.frames()[1].evaluate(repaint)
        same = (await stage.screenshot({ animations: 'disabled' })).equals(await file.screenshot({ animations: 'disabled' }))
      }
      assert.ok(same, `${slug} on a ${name}, ${colorScheme}`)
      assert.deepEqual(asked, [])
      await page.close()
      await file.close()
    }
  }
})

test('slides in an exported file fit the window, also when it gets its height after the file has started', { timeout: 60000 }, async () => {
  served = (await exported('late', SLIDES)).html
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } })
  await page.addInitScript(() => { // what a slow browser was seen to do: no height at first, and no resize event
    if (window !== top) return
    const real = Object.getOwnPropertyDescriptor(window, 'innerHeight').get
    let n = 0
    Object.defineProperty(window, 'innerHeight', { get: () => (n++ ? real.call(window) : 0) })
  })
  await page.goto(filesAt)
  await page.locator('html[data-shown=live]').waitFor({ state: 'attached' })
  const scale = await page.locator('iframe').evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a)
  assert.equal(scale.toFixed(3), (900 / 650).toFixed(3))
  await page.close()
})

test('an exported file holds no comment, answer, older version, note, key, address or folder', { timeout: 60000 }, async () => {
  talkboard.store.show('held', { source: '<h1>Held</h1><p id="p">OLDER-WORDS</p>', title: 'Held', note: 'VERSION-NOTE' })
  talkboard.store.comment('held', [{ key: '#p', label: 'p', text: 'SAID-BY-PERSON', version: 1 }])
  talkboard.store.reply('held', 1, { text: 'SAID-BY-AGENT' })
  const { html, out } = await exported('held', `<h1>Held</h1><!-- NOTE-TO-SELF --><p id="p" icon="no-such-icon">Words</p><svg viewBox="0 0 9 9" width="9" sodipodi:docname="FOLDER-A" inkscape:export-filename="FOLDER-B"><metadata>EDITOR-C</metadata><rect width="9" height="9"/></svg>`, 'Held')
  assert.ok(html.includes('Words'))
  for (const word of ['OLDER-WORDS', 'VERSION-NOTE', 'SAID-BY-PERSON', 'SAID-BY-AGENT', 'NOTE-TO-SELF', 'FOLDER-A', 'FOLDER-B', 'EDITOR-C', talkboard.key, dir, process.cwd(), base, '127.0.0.1']) assert.ok(!html.includes(word), word)
  assert.match(out, /can read everything on the board, and what is only in its source/)
})

test('an exported file keeps what stands after a tag that closes itself, and loses the notes there', { timeout: 60000 }, async () => {
  const { html } = await exported('closed', '<h1>Closed</h1><svg viewBox="0 0 9 9" width="9"><metadata/><style/><!-- NOTE-A --><rect width="9" height="9"/></svg><p id="p">BETWEEN</p><svg viewBox="0 0 9 9" width="9"><metadata about="a > b">NOTE-B</metadata></svg><style>p { color: teal }</style>')
  assert.ok(html.includes('BETWEEN'))
  for (const word of ['NOTE-A', 'NOTE-B']) assert.ok(!html.includes(word), word)
})

test('a drawing written into an address loses its notes as well, or the command says that it could not', { timeout: 60000 }, async () => {
  const drawing = (note) => `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='16'%3E%3C!-- ${note} --%3E%3Crect width='24' height='16' fill='teal'/%3E%3C/svg%3E`
  const { html, out } = await exported('address', `<h1>Address</h1><style>h1 { background: url("${drawing('NOTE-A')}") }</style><img id="one" alt="" src="${drawing('NOTE-B')}"><img id="two" alt="" srcset="${drawing('NOTE-C')} 2x"><p>An address such as data:image/svg+xml,… holds a picture</p>`)
  for (const word of ['NOTE-A', 'NOTE-B', 'NOTE-C']) assert.ok(!html.includes(word), word)
  assert.doesNotMatch(out, /cannot clean/)
  const { page } = await open(html)
  for (const [id, width] of [['one', 24], ['two', 12]]) assert.equal(await page.frameLocator('iframe').locator(`#${id}`).evaluate((el) => el.naturalWidth), width, id)
  await page.close()
  assert.match((await exported('entities', `<h1>Entities</h1><img alt="" src="${drawing('NOTE-D').replaceAll("'", '&quot;')}">`)).out, /note: 1 picture is of a kind that talkboard cannot clean/)
})

test('an exported file has the logos of the server, also when the command runs where they are not installed', { timeout: 60000 }, async () => {
  const pack = join(dir, 'node_modules/@iconify-json/logos'), before = process.env.TALKBOARD_HOME
  mkdirSync(pack, { recursive: true })
  writeFileSync(join(pack, 'icons.json'), JSON.stringify({ width: 24, height: 24, icons: { 'parcel-post': { body: '<path id="LOGO-OF-SERVER" d="M0 0h24v24H0z"/>' } } }))
  process.env.TALKBOARD_HOME = dir // of the server, which runs in this process
  try {
    talkboard.store.show('logo', { source: '<h1>Logo</h1><div class="box" id="a" icon="parcel-post">Parcel post</div>', title: 'Logo' })
    const { code, out, err } = await run(['export', 'logo'], { TALKBOARD_HOME: join(dir, 'elsewhere'), TALKBOARD_KEY: talkboard.key })
    assert.equal(code, 0, err)
    assert.doesNotMatch(out, /note:/)
    const html = readFileSync(join(dir, 'logo-export.html'), 'utf8'), live = html.indexOf('id="tb-export-live"')
    assert.ok(html.slice(live).includes('LOGO-OF-SERVER'), 'in a browser')
    assert.ok(html.slice(0, live).includes('LOGO-OF-SERVER'), 'where no scripts run')
  } finally {
    if (before === undefined) delete process.env.TALKBOARD_HOME
    else process.env.TALKBOARD_HOME = before
  }
})

test('scripts on a board do not run in an exported file either, and it leads nowhere by itself', { timeout: 60000 }, async () => {
  const bad = 'document.documentElement.dataset.ran=1;top.document.title=String.fromCharCode(114,97,110)'
  const { html } = await exported('bad', `<h1>Orders</h1><meta http-equiv="refresh" content="0;url=https://example.com/away"><link rel="stylesheet" href="https://example.com/a.css">
<script>${bad}</script><script src="data:text/javascript,${encodeURIComponent(bad)}"></script><img src="x" onerror="${bad}"><img src="https://example.com/a.png"><p id="p" onclick="${bad}">press</p><svg onload="${bad}"></svg>
<style>body { visibility: hidden } iframe { display: none !important } #tb-board { visibility: visible }</style>`, 'Orders')
  for (const javaScriptEnabled of [true, false]) {
    const { page, asked } = await open(html, { javaScriptEnabled })
    const board = javaScriptEnabled ? page.frameLocator('iframe') : page
    await board.locator('#p').click()
    await page.waitForTimeout(500)
    assert.equal(await page.title(), 'Orders')
    if (javaScriptEnabled) assert.equal(await board.locator('html').getAttribute('data-ran'), null)
    assert.deepEqual(asked, [])
    assert.equal(page.url(), filesAt)
    await page.close()
  }
})

test('an exported file carries the licences of what is in it', { timeout: 60000 }, async () => {
  const { html } = await exported('licences', BOARD)
  for (const words of ['SIL OPEN FONT LICENSE', 'Bitstream Vera', 'Lucide', 'Tabler', 'Permission is hereby granted', 'Mike Bostock', 'Knut Sveidqvist']) assert.ok(html.slice(0, html.indexOf('-->')).toLowerCase().includes(words.toLowerCase()), words)
})

test('an exported file shows the drawing where no scripts run, and the command says so when it cannot', { timeout: 90000 }, async () => {
  const { html } = await exported('still', BOARD)
  const { page } = await open(html, { ...SCREENS.phone, javaScriptEnabled: false })
  const shown = await page.evaluate(() => ({ arrows: document.querySelectorAll('#tb-lines path').length, bars: document.querySelectorAll('tb-chart [data-tb]').length, mermaid: document.querySelectorAll('.mermaid svg').length, pics: document.querySelectorAll('svg.tb-pic').length, wide: document.documentElement.scrollWidth }))
  for (const [what, n] of Object.entries(shown)) assert.ok(n > 0, what)
  assert.ok(shown.wide <= 390, `${shown.wide}px wide`)
  await page.close()

  const without = await run(['export', 'still', 'without.html'], { TALKBOARD_BROWSER: join(dir, 'no-browser') })
  assert.equal(without.code, 0, without.err)
  assert.match(without.out, /note: the file shows nothing where scripts do not run/)
  const { page: live } = await open(readFileSync(join(dir, 'without.html'), 'utf8'))
  await live.frameLocator('iframe').locator('#aya').waitFor()
  await live.close()
})

test('where no scripts run, an exported file has no gap between a picture and its words on a wide screen', { timeout: 60000 }, async () => {
  const words = 'takes the parcel, weighs it, prints a label and puts it on the shelf behind the desk'
  const { html } = await exported('gap', `<h1>Desk</h1><div class="row"><div class="box" pic="robot"><strong>Counter</strong>${words}</div><div class="box" pic="robot"><strong>Van</strong>leaves at noon</div></div>`)
  const room = async (options) => {
    const { page } = await open(html, { ...options, javaScriptEnabled: false })
    const found = await page.evaluate(() => [...document.querySelectorAll('.tb-pic')].map((pic) => parseFloat(getComputedStyle(pic).marginBottom)))
    await page.close()
    return found
  }
  const [long, short] = await room(SCREENS.phone)
  assert.ok(long > 0 && short === 0, `on a phone the sentence still ends beside its picture: ${long}px, ${short}px`)
  assert.deepEqual(await room({ viewport: { width: 1000, height: 700 } }), [6, 6])
})

// Two colours, and EXIF that turns them, with a place, a camera and a day in it; each also has a comment of its format. Made for this test.
const PHOTOS = {
  jpeg: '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',
  progressive: '/9j/4AAQSkZJRgABAQAAAQABAAD/4QEORXhpZgAATU0AKgAAAAgABQEOAAIAAAAOAAAASgEQAAIAAAAJAAAAWAESAAMAAAABAAYAAIdpAAQAAAABAAAAYoglAAQAAAABAAAAoAAAAABUQUtFTi1BVC1IT01FAENBTUVSQS05AAAAA5ADAAIAAAAUAAAAjKACAAMAAAABABgAAKADAAMAAAABABAAAAAAAAAyMDI2OjEyOjMwIDEwOjAwOjAwAAAEAAEAAgAAAAJOAAAAAAIABQAAAAMAAADWAAMAAgAAAAJFAAAAAAQABQAAAAMAAADuAAAAAAAAADMAAAABAAAAHAAAAAEAAAAoAAAAAQAAAAAAAAABAAAAAAAAAAEAAAAFAAAAAf/bAEMAAwICAwICAwMDAwQDAwQFCAUFBAQFCgcHBggMCgwMCwoLCw0OEhANDhEOCwsQFhARExQVFRUMDxcYFhQYEhQVFP/bAEMBAwQEBQQFCQUFCRQNCw0UFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFP/CABEIABAAGAMBIgACEQEDEQH/xAAXAAEBAQEAAAAAAAAAAAAAAAAHAAYI/8QAFQEBAQAAAAAAAAAAAAAAAAAABgL/2gAMAwEAAhADEAAAAcA4uAHKV8uB5qF//8QAFhABAQEAAAAAAAAAAAAAAAAABxAA/9oACAEBAAEFAsZ1Un//xAAgEQAAAwkBAAAAAAAAAAAAAAAAERQCAwQFBhNBYWJx/9oACAEDAQE/AZlUCiFbd2iMs78C7kf/xAAhEQAAAwgDAAAAAAAAAAAAAAAABRECAwQSExZBYWOh4f/aAAgBAgEBPwEuLa8Uy7nRVxoW5y9ej//EABgQAAMBAQAAAAAAAAAAAAAAAAUQg8IA/9oACAEBAAY/AuJT0xlcr//EABQQAQAAAAAAAAAAAAAAAAAAACD/2gAIAQEAAT8hVr//2gAMAwEAAgADAAAAEL//AP/EABwRAAEDBQAAAAAAAAAAAAAAAAABETEhUXHh8P/aAAgBAwEBPxDOoVwhYbY4fR//xAAZEQACAwEAAAAAAAAAAAAAAAABURAhMXH/2gAIAQIBAT8Q6kFsIsKH/8QAFBABAAAAAAAAAAAAAAAAAAAAIP/aAAgBAQABPxBBv//Z',
  webp: 'UklGRrABAABXRUJQVlA4WAoAAAAMAAAAFwAADwAAVlA4IFgAAACQAwCdASoYABAALiUYjEYREREBABIlqALscgCr/9wABNgClbocAP79AZv/+hxO//9sIz//4KRb/9GH+raX3t/Hn5QZyD//uwv//cofLA00B5H3bIE6mAAARVhJRgYBAABNTQAqAAAACAAFAQ4AAgAAAA4AAABKARAAAgAAAAkAAABYARIAAwAAAAEABgAAh2kABAAAAAEAAABiiCUABAAAAAEAAACgAAAAAFRBS0VOLUFULUhPTUUAQ0FNRVJBLTkAAAADkAMAAgAAABQAAACMoAIAAwAAAAEAGAAAoAMAAwAAAAEAEAAAAAAAADIwMjY6MTI6MzAgMTA6MDA6MDAAAAQAAQACAAAAAk4AAAAAAgAFAAAAAwAAANYAAwACAAAAAkUAAAAABAAFAAAAAwAAAO4AAAAAAAAAMwAAAAEAAAAcAAAAAQAAACgAAAABAAAAAAAAAAEAAAAAAAAAAQAAAAUAAAABWE1QICQAAAA8eDp4bXBtZXRhPlRBS0VOLUFULUhPTUU8L3g6eG1wbWV0YT4=',
  png: 'iVBORw0KGgoAAAANSUhEUgAAABgAAAAQCAIAAACDRijCAAAAFXRFWHRDb21tZW50AFRBS0VOLUFULUhPTUULDYTeAAAAI2lUWHRYTUw6Y29tLmFkb2JlLnhtcAAAAAAAVEFLRU4tQVQtSE9NRQGD+XgAAAEGZVhJZk1NACoAAAAIAAUBDgACAAAADgAAAEoBEAACAAAACQAAAFgBEgADAAAAAQAGAACHaQAEAAAAAQAAAGKIJQAEAAAAAQAAAKAAAAAAVEFLRU4tQVQtSE9NRQBDQU1FUkEtOQAAAAOQAwACAAAAFAAAAIygAgADAAAAAQAYAACgAwADAAAAAQAQAAAAAAAAMjAyNjoxMjozMCAxMDowMDowMAAABAABAAIAAAACTgAAAAACAAUAAAADAAAA1gADAAIAAAACRQAAAAAEAAUAAAADAAAA7gAAAAAAAAAzAAAAAQAAABwAAAABAAAAKAAAAAEAAAAAAAAAAQAAAAAAAAABAAAABQAAAAESAhDZAAAAMklEQVR4nGM8ISfHQAgY3blDUA0TQRVEglGDhqJBjL9+/SKoSMrpHEE1g89rowbR0SAAg6IHJRGiVFgAAAAASUVORK5CYII=',
  gif: 'R0lGODlhGAAQAIMAAJkAAMwAAJkzM8wzMwAzmTMzmTNmmQAzzDMzzABmzDNmzP/MzP//zP/M/8z//////yH/C05FVFNDQVBFMi4wAwEAAAAh/g1UQUtFTi1BVC1IT01FACH5BAAeAAAALAAAAAAYABAAAAigAAcEEEhwoMEHCBMqREiw4UCCCyM+KOhwgMCEDhAuQJhx4kODBQUk3MhRo8cBACymRHlRosKKFAdgHPkSJEiIJB8s6Jiwok2ZPBUG7ciz4wEEB5IqRZrUpcKkSBFEPVCgqcmIDI4eMJBUAYEDCqzO3PmgwQOoaJkiLenyaAKkb8FqpamQAcIDX7WiTXBA4kajUt8SCKtX6N+neqMmqHogIAAh+QQBHgATACwAAAAAGAAQAITMAACZMwDMMwCZADPMADOZMzPMMzMzM5kAM8wzM8wAZswzZsz/zMzM/8z//8zMzP//zP/M//////8AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIvAARJEAgkODAghMSKlyY0CACBQcTKBDIsOIEiQMHLig4UKGDCREgJPw4wSFEgxMPJIwgQeSEjyEvPjxA8EBKghYZctyJ0ePKlgoLnjyJUMKEBxMkkAxK9OBGig1yLiU5NaEAAlevAjAAgADXnAuxihXA1UBWhUYrSrhqoOyArFgVQojwEYIDlhAEFNi6lS3bhFFzjjWAlWuBq2gVRkiasC+BAF63ik3ocgIEowxAsi3Ml7CAhXdfhoXrt3BAADs=',
}
const AVIF = Buffer.from('\0\0\0\x1cftypavif\0\0\0\0avifmif1TAKEN-AT-HOME').toString('base64')

test('photos in an exported file keep their look and turn, and lose where and when they were taken', { timeout: 60000 }, async () => {
  const img = (type, data) => `<img src="data:image/${type.replace('progressive', 'jpeg')};base64,${data}">`
  const inSvg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><!-- TAKEN-AT-HOME -->${img('jpeg', PHOTOS.jpeg).replace('<img src', '<image href').replace('>', '/>')}</svg>`).toString('base64')
  const { html, out } = await exported('photos', `<h1>Photos</h1><style>h1 { background: url(data:image/png;base64,${PHOTOS.png}) }</style>${Object.entries({ ...PHOTOS, 'svg+xml': inSvg }).map(([type, data]) => img(type, data)).join('')}`)
  assert.doesNotMatch(out, /cannot clean/)
  const urls = JSON.parse(html.match(/id="tb-export-live">(.*)<\/script>/)[1]).match(/data:image\/(png|jpeg|webp|gif|svg\+xml);base64,[\w+/=]+/g)
  assert.equal(urls.length, 7)
  const taken = [...html.matchAll(/base64,([\w+/=]+)/g)].map((m) => Buffer.from(m[1], 'base64').toString('latin1'))
  for (const word of ['TAKEN-AT-HOME', 'CAMERA-9', '2026:12:30']) assert.ok(!taken.some((t) => t.includes(word)), word)
  const page = await browser.newPage()
  const pixels = (url) => page.evaluate(async (src) => {
    const el = new Image()
    el.src = src
    await el.decode()
    const c = Object.assign(document.createElement('canvas'), { width: el.naturalWidth, height: el.naturalHeight }), g = c.getContext('2d')
    g.drawImage(el, 0, 0)
    return `${c.width}x${c.height} ${g.getImageData(0, 0, c.width, c.height).data}`
  }, url)
  const before = ['png', ...Object.keys(PHOTOS)].map((type) => `data:image/${type.replace('progressive', 'jpeg')};base64,${PHOTOS[type]}`)
  for (const [i, url] of before.entries()) assert.equal(await pixels(urls[i]), await pixels(url), url.slice(0, 20))
  assert.match(await pixels(urls[1]), /^16x24 /, 'the photo is still turned')
  await page.close()

  assert.match((await exported('unknown', `<h1>Photo</h1>${img('avif', AVIF)}`)).out, /note: 1 picture is of a kind that talkboard cannot clean/)
})

test('the Export button saves the version on the screen, and says first what is in the file', { timeout: 60000 }, async () => {
  talkboard.store.show('button', { source: '<h1>First</h1><div class="box" id="a">EARLIER-WORDS</div>', title: 'Button' })
  talkboard.store.show('button', { source: `<h1>Second</h1><div class="row"><div class="box" id="a">Newer</div><div class="box" id="b">Next</div></div><tb-link from="a" to="b">then</tb-link><pre class="mermaid">flowchart LR\n  c --> d</pre><img alt="" src="data:image/avif;base64,${AVIF}">`, title: 'Button' })
  for (const [name, screen] of Object.entries(SCREENS)) {
    const page = await browser.newPage({ ...screen, colorScheme: 'dark' })
    page.setDefaultTimeout(15000)
    await page.addInitScript(() => { // the browser may run on another machine, and the download with it
      const make = URL.createObjectURL
      URL.createObjectURL = (blob) => make(globalThis.saved = blob)
    })
    await page.goto(`${base}/button`)
    if (name === 'phone') {
      await page.setViewportSize({ width: 340, height: 740 })
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 340, 'the buttons fit beside the version')
    }
    await page.getByRole('button', { name: 'Export' }).click()
    await page.getByRole('menuitem', { name: 'Web page (HTML)' }).click()
    const ask = page.getByRole('alertdialog')
    await ask.getByText(/can read everything on the board.*Size: [\d.]+ MB.*one picture/).waitFor()
    const coming = page.waitForEvent('download')
    await ask.getByRole('button', { name: 'Save file' }).click()
    const file = await coming
    assert.equal(file.suggestedFilename(), 'button-export.html')
    await ask.waitFor({ state: 'hidden' })
    const html = await page.evaluate(() => globalThis.saved.text())
    assert.ok(html.includes('Newer') && !html.includes('EARLIER-WORDS'), name)
    const { page: still } = await open(html, { ...SCREENS.phone, javaScriptEnabled: false })
    assert.ok(await still.locator('#tb-lines path').count() > 0, 'the drawing for where no scripts run is in it')
    await still.close()
    await page.close()
  }
})

test('export writes over its own file, and over no other', { timeout: 60000 }, async () => {
  writeFileSync(join(dir, 'mine.html'), '<h1>My draft</h1>')
  talkboard.store.show('mine', { source: '<h1>Mine</h1>', title: 'Mine' })
  const no = { TALKBOARD_BROWSER: join(dir, 'no-browser') }, kept = await run(['export', 'mine', 'mine.html'], no)
  assert.equal(kept.code, 1)
  assert.match(kept.err, /exists and is not an exported board/)
  assert.equal(readFileSync(join(dir, 'mine.html'), 'utf8'), '<h1>My draft</h1>')
  for (let i = 0; i < 2; i++) assert.equal((await run(['export', 'mine'], no)).code, 0)
  assert.ok(existsSync(join(dir, 'mine-export.html')))
})
