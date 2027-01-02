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

async function open(slug, source, screen = SCREENS.pc, script) {
  if (source) talkboard.store.show(slug, { source, title: slug })
  const page = await browser.newPage(screen)
  if (script) await page.addInitScript(script)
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

test('a browser without computedStyleMap draws the whole board, with people beside each other', { timeout: 60000 }, async () => {
  const own = `<div class="row"><div class="cast" id="own" style="grid-template-columns: 1fr; width: 180px">${people('Lea', 'Max')}</div><div class="box">Door</div></div>`
  const source = `<h1>Queue</h1><div class="row"><div class="group" id="queue"><h3>Waiting</h3><div class="cast">${people('Finn', 'Gil', 'Hana')}</div></div><div class="box" id="desk">Counter</div></div>${own}<tb-link from="queue" to="desk">a parcel</tb-link>`
  const page = await open('older', source, SCREENS.pc, () => { delete Element.prototype.computedStyleMap })
  assert.equal(await page.evaluate(() => typeof Element.prototype.computedStyleMap), 'undefined')
  assert.equal(await page.locator('#tb-lines .wire').count(), 1)
  const [finn, hana, lea, max] = await Promise.all(['#Finn', '#Hana', '#Lea', '#Max'].map((q) => box(page, q)))
  assert.ok(hana.left > finn.right && hana.top === finn.top, 'Hana stands beside Finn')
  assert.ok(max.top >= lea.bottom, 'a column that was written stays one')
  await page.close()
})

test('a chart in a row joined by arrows stays wide enough to read when the row becomes one line', { timeout: 60000 }, async () => {
  const chart = '<tb-chart type="bars" title="Parcels a day">day, parcels\nMonday, 3\nTuesday, 5\nWednesday, 4</tb-chart>'
  const part = (id) => `<div class="box" id="${id}"><strong>${id}</strong>checks the address, then the weight of it</div>`
  const page = await open('chart', `<h1>Parcels</h1><div class="row">${part('Counter')}${part('Shelf')}<div class="group" id="days"><h3>Each day</h3>${chart}</div>${part('Van')}</div>${chain(['Counter', 'Shelf', 'days', 'Van'], 'a heavy parcel')}`)
  const [days, van, drawn] = await Promise.all(['#days', '#Van', 'tb-chart'].map((q) => box(page, q)))
  assert.ok(van.left > days.right, 'Van stands beside the chart')
  assert.ok(drawn.width >= 280, `the chart is ${drawn.width}px wide`)
  assert.match(await page.locator('tb-chart svg').textContent(), /Wednesday/)
  await page.close()
})

test('people on a slide do not take the width that the words beside them need', { timeout: 60000 }, async () => {
  const names = ['Counter', 'Warehouse', 'Delivery']
  const page = await open('slide', `<tb-slide><h2>Queue</h2><div class="row"><div class="group" id="queue"><h3>Waiting</h3><div class="cast">${people('Finn', 'Gil', 'Hana')}</div></div>${names.map((n) => `<div class="box" id="${n}"><strong>${n}</strong></div>`).join('')}</div>${chain(['queue', ...names], 'parcel')}</tb-slide>`)
  const lines = await page.evaluate((names) => names.map((n) => Math.round(document.querySelector(`#${n} strong`).offsetHeight / parseFloat(getComputedStyle(document.querySelector(`#${n} strong`)).lineHeight))), names)
  assert.deepEqual(lines, [1, 1, 1])
  assert.match((await problems(page)).join('\n'), /in the \.cast with "Finn" stand in one column/)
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

test('a row is not made narrower where the words in it would run over each other', { timeout: 60000 }, async () => {
  const list = '<div id="list" style="border: 2px solid"><div style="height: 30px">9:30 Finn</div><div style="height: 30px">10:00 Gil, who comes by the counter</div><div style="height: 30px">10:30 free</div></div>'
  const ids = ['Ana', 'Ben', 'list', 'Cleo', 'Dan']
  const page = await open('heights', `<h1>Parcels</h1><div class="row">${people('Ana', 'Ben')}${list}${people('Cleo', 'Dan')}</div>${chain(ids, 'a parcel')}`, { viewport: { width: 1100, height: 800 } })
  assert.deepEqual((await problems(page)).filter((p) => /overlaps/.test(p)), [])
  await page.close()
})

const LAMPS = '<style>.lamps { display: grid; grid-template-columns: repeat(6, 1fr); gap: 12px } .lamps i { height: 44px; border-radius: 50%; background: #f5c542 } .mid { max-width: 520px; margin: 12px auto }</style>'
const lamps = (id) => `<div class="lamps mid" id="${id}">${'<i></i>'.repeat(6)}</div>`
const parcels = (id) => `<tb-chart id="${id}" type="bars" title="Parcels">day, parcels\nMonday, 3\nTuesday, 5\nWednesday, 4</tb-chart>`

test('a chart or shapes without words do not vanish where a flex box is as narrow as its words', { timeout: 60000 }, async () => {
  const slides = `${LAMPS}<tb-slide><h2>Lamps</h2>${lamps('a')}</tb-slide><tb-slide><h2>Lamps in a place</h2><div class="mid">${lamps('b')}</div></tb-slide><tb-slide><h2>Parcels</h2><div class="mid">${parcels('c')}</div></tb-slide><tb-slide><h2>Beside a box</h2><div class="row"><div>${parcels('d')}</div><div class="box">Counter</div></div></tb-slide>`
  const plain = `${LAMPS}<h1>Lamps</h1><div style="display: flex; flex-direction: column; align-items: center">${lamps('a')}<div>${lamps('b')}</div><div>${parcels('c')}</div></div><div class="row"><div class="group">${parcels('d')}</div><div class="box">Counter</div></div>`
  const got = {}
  for (const [name, source, screen] of [['slides', slides, { viewport: { width: 1000, height: 800 } }], ['pc', plain, SCREENS.pc], ['phone', plain, SCREENS.phone]]) {
    const page = await open(`squeezed-${name}`, source, screen)
    got[name] = await page.evaluate(() => [...['a', 'b'].map((id) => document.querySelector(`#${id} i`).getBoundingClientRect().width > 30), ...['c', 'd'].map((id) => (document.querySelector(`#${id} svg`)?.getBoundingClientRect().width ?? 0) > 230)])
    assert.deepEqual(await problems(page), [])
    await page.close()
  }
  const all = [true, true, true, true]
  assert.deepEqual(got, { slides: all, pc: all, phone: all })
})

test('things of one form in a row come out equally wide where one of them would have vanished', { timeout: 60000 }, async () => {
  const day = (name) => `<div class="day">${name && `<b>${name}</b>`}<div class="bar"></div></div>`
  const row = `<style>.bar { height: 14px; background: #3f78bd }</style><div class="row">${['Mon', '', 'Wednesday'].map(day).join('')}</div>`
  const charts = `<div class="row">${['a', 'b', 'c'].map((id) => `<div>${parcels(id)}</div>`).join('')}</div>`
  for (const [name, source, screen] of [['even-pc', `<h1>Week</h1>${row}${charts}`, SCREENS.pc], ['even-slides', `<tb-slide><h2>Week</h2>${row}</tb-slide><tb-slide><h2>Parcels</h2>${charts}</tb-slide>`, { viewport: { width: 1000, height: 800 } }]]) {
    const page = await open(name, source, screen)
    const got = await page.evaluate(() => ['.bar', 'tb-chart'].map((q) => [...document.querySelectorAll(`#tb-board ${q}`)].map((el) => Math.round((el.querySelector('.tb-plot > svg') ?? el).getBoundingClientRect().width))))
    assert.deepEqual(got.map((all) => [all.length, Math.max(...all) - Math.min(...all) < 2, all[0] > 200]), [[3, true, true], [3, true, true]], `${name}: ${JSON.stringify(got)}`)
    assert.deepEqual(await problems(page), [])
    await page.close()
  }
})

test('shapes that show stay as wide as the words over them, alone or many beside each other', { timeout: 60000 }, async () => {
  const days = (n) => `<div class="days">${Array.from({ length: n }, (_, i) => `<div><b>Day ${i + 1}</b><div class="bar"></div></div>`).join('')}</div>`
  const things = `<div class="mid"><b>42%</b><div class="bar"></div></div><div class="mid"><b>December</b><div class="cells">${'<span>12</span>'.repeat(7)}${'<i></i>'.repeat(7)}</div></div>`
  const source = `<style>.bar { height: 14px; background: #3f78bd } .days { display: flex; gap: 12px; justify-content: center } .mid { margin: auto } .cells { display: grid; grid-template-columns: repeat(7, 1fr); gap: 4px } .cells i { height: 16px; background: #7a9 } .center { display: flex; flex-direction: column; align-items: center }</style>`
  const slides = `${source}<tb-slide><h2>Days</h2>${days(10)}</tb-slide><tb-slide><h2>Share</h2>${things}</tb-slide>`
  const plain = `${source}<h1>Days</h1><div class="row">${days(6)}<div class="group"><h3>Stock</h3><div class="bar"></div></div><div class="box">Counter</div></div><div class="center">${things}</div>`
  for (const [name, board, screen] of [['shown-slides', slides, { viewport: { width: 1000, height: 800 } }], ['shown-pc', plain, SCREENS.pc]]) {
    const page = await open(name, board, screen)
    const wide = await page.evaluate(() => [...document.querySelectorAll('#tb-board :is(.bar, .cells)')].map((el) => Math.round(el.getBoundingClientRect().width)))
    assert.equal(wide.length, name === 'shown-pc' ? 9 : 12)
    assert.deepEqual(wide.filter((w) => w > 200 || w < 20), [])
    assert.deepEqual(await settled(page), [])
    await page.close()
  }
})

test('a width that was written, and what is narrow on purpose, stay', { timeout: 60000 }, async () => {
  const source = `${LAMPS}<tb-slide><h2>Lamps</h2><div class="lamps" id="own" style="width: 120px; margin: auto">${'<i></i>'.repeat(6)}</div><div class="box" id="card" style="margin: auto"><strong>Counter</strong><div style="height: 2px; background: red"></div>open until six</div></tb-slide><div class="row"><div id="line" style="height: 60px; border-left: 2px solid"></div><div class="box">Shelf</div></div><div id="track" style="height: 12px; background: #ddd"><div style="width: 0%; height: 12px; background: red"></div></div><style>.bar { height: 12px; background: red }</style><div class="row"><div class="card"><b>Ana</b><div class="bar" style="width: 0%"></div></div><div class="card"><b>Ben</b><div class="bar" style="width: 40%"></div></div><div>${lamps('beside')}</div></div>`
  const page = await open('on-purpose', source, { viewport: { width: 1000, height: 800 } })
  assert.deepEqual([(await box(page, '#own')).width, (await box(page, '#card')).width < 200, (await box(page, '#line')).width], [120, true, 2])
  // Bars at 0% and 40% are as they were meant, though lamps in the same row had to be opened up.
  assert.deepEqual(await page.evaluate(() => [...[...document.querySelectorAll('.card')].map((el) => el.offsetWidth < 60), document.querySelector('#beside').offsetWidth > 200]), [true, true, true])
  assert.deepEqual(await problems(page), [])
  await page.close()
})

test('a drawing that still came out 0px wide is reported, and what the report says helps', { timeout: 60000 }, async () => {
  const at = (style) => `${LAMPS}<h1>Lamps</h1><div style="display: grid; justify-items: center"><div class="lamps" id="lamps" style="${style}">${'<i></i>'.repeat(6)}</div><div style="${style}">${parcels('chart')}</div></div>`
  const said = []
  for (const style of ['', 'width: min(100%, 520px)']) {
    const page = await open('empty', at(style))
    said.push((await problems(page)).map((p) => p.replace(/: .*/, '')))
    await page.close()
  }
  assert.deepEqual(said, [['Chart "Parcels" is not drawn', '"#lamps" does not show'], []])
})

test('a drawing squeezed to a sliver by the words over it is reported, and what the report says helps', { timeout: 60000 }, async () => {
  const said = []
  for (const style of ['', 'width: min(100%, 520px)']) {
    const page = await open('sliver', `${LAMPS}<h1>Lamps</h1><div class="row"><div style="${style}"><b>Six lamps</b><div class="lamps" id="lamps">${'<i></i>'.repeat(6)}</div></div></div><div class="row"><div class="group" style="${style}"><h3>North</h3>${parcels('chart')}</div></div>`)
    said.push((await problems(page)).map((p) => p.replace(/: .*/, '')))
    await page.close()
  }
  assert.deepEqual(said, [['Chart "Parcels" is too narrow to read', '"#lamps" is too narrow to make out'], []])
})

test('on a phone words stay beside their picture, in a row that starts at the top as well', { timeout: 60000 }, async () => {
  const row = (how) => `<div class="row${how}"><div pic="person worry"><strong>患者</strong>予約を変えたい</div><div class="box" pic="support"><strong>Reception</strong>looks for a free time</div></div>`
  const page = await open('beside', `<h1>Desk</h1>${row(' top')}${row('')}`, SCREENS.phone)
  const tall = await page.evaluate(() => [...document.querySelectorAll('#tb-board .row > [pic]')].map((el) => Math.round(el.offsetHeight)))
  assert.deepEqual(tall.slice(0, 2), tall.slice(2))
  await page.close()
})

test('on a phone a sentence that begins beside its picture ends beside it, where its words fit there', { timeout: 60000 }, async () => {
  const label = 'The counter takes the parcel, weighs it and prints a label. '
  const source = `<h1>Desk</h1><div class="row"><div pic="robot" id="plain"><strong>Counter</strong>takes the parcel, <b>weighs</b> it, prints a label and puts it on the shelf</div><div class="box" pic="robot" id="box"><strong>Counter</strong><p>${label}${label}</p><p>Open until six, also on the days before a holiday</p></div></div>
<div class="row"><div pic="robot" id="short"><strong>Van</strong>leaves at noon</div><div class="box" pic="robot" id="many"><strong>Counter</strong>${label.repeat(7)}</div><div class="box" pic="robot" id="word" style="--pic: 130px"><strong>Counter</strong>takes every parcel, weighs it, prints a label and, when nobody is waiting there, sorts out misunderstandings</div><div pic="robot" id="thin" style="width: 150px"><strong>Shelf</strong>what no one came for so far</div><div style="height: 172px"><div class="col"><div class="box" pic="robot" id="full"><strong>Counter</strong>${label}${label}</div></div></div></div>
<div class="row"><div class="box" pic="robot" id="code"><strong>Counter</strong><p>Opens the desk for everyone in town, and</p><p>Runs <code>desk open</code> each morning and <code>desk close</code> at night</p></div></div>
<div class="col" style="height: 300px; justify-content: center"><div pic="robot" id="middle"><strong>Counter</strong>${label}${label}</div></div>
<div style="display: flex; align-items: center"><div style="width: 30px; height: 260px"></div><div class="col" style="flex: 1"><div class="box" pic="robot" id="level" style="margin: 0"><strong>Counter</strong>${label}${label}</div></div></div>
<div style="height: 110px"><div class="col"><div class="box" pic="robot" id="past"><strong>Counter</strong>${label}${label}</div></div></div>`
  const page = await open('sentence', source, SCREENS.phone)
  /** For the strong and each text after it: how many of its lines start beside the picture, and how many under it. */
  const lines = (id) => page.evaluate((id) => {
    const host = document.getElementById(id), { right } = host.querySelector('.tb-pic').getBoundingClientRect(), range = document.createRange()
    return [...host.childNodes].filter((n) => n.nodeType === 3 || /^(P|STRONG)$/.test(n.nodeName)).map((n) => {
      range.selectNodeContents(n)
      const under = [...range.getClientRects()].filter((r) => r.width > 1).map((r) => r.left < right - 1)
      return under.includes(true) ? (under.includes(false) ? 'split' : 'under') : 'beside'
    })
  }, id)
  assert.deepEqual(await lines('plain'), ['beside', 'beside', 'beside'])
  assert.deepEqual(await lines('box'), ['beside', 'beside', 'under'], 'the next paragraph has the full width')
  // Where the place stands in the middle of a height, it moves while it gets taller.
  for (const id of ['middle', 'level']) assert.deepEqual(await lines(id), ['beside', 'beside'], id)
  assert.deepEqual(await lines('code'), ['beside', 'beside', 'split'], 'a paragraph that begins under the picture stays there, though a part of it starts further right')
  // These stay as the browser puts them: many lines, a word that would be cut, a narrow place, a height without room or already too small.
  for (const id of ['short', 'many', 'word', 'thin', 'full', 'code', 'past']) assert.equal(await page.evaluate((id) => getComputedStyle(document.getElementById(id).querySelector('.tb-pic')).marginBottom, id), '0px', id)
  for (const id of ['many', 'word', 'thin']) assert.equal((await lines(id))[1], 'split', id)
  await page.close()
  // On a wider screen the picture stands above its words again.
  const outer = await browser.newPage(SCREENS.phone)
  await outer.goto(`${base}/sentence`)
  const frame = await (await outer.waitForSelector('iframe')).contentFrame(), set = (is) => frame.waitForFunction((is) => {
    const pic = document.querySelector('#plain > .tb-pic') // not there until the board has been drawn
    return !!pic && parseFloat(getComputedStyle(pic).marginBottom) > 6 === is
  }, is, { timeout: 5000 })
  await set(true)
  await outer.setViewportSize(SCREENS.pc.viewport)
  await set(false)
  await outer.close()
})

test('on a phone the paragraph after a sentence beside a picture begins under the picture, however close the lines are', { timeout: 60000 }, async () => {
  const words = { ja: '受付は荷物を受け取って重さを量り、ラベルを印刷してから奥の棚に置く。', en: 'The counter takes the parcel, weighs it and prints a label. ' }
  const cases = Object.keys(words).flatMap((lang) => [0.9, 1, 1.1, 1.2, 1.5].map((high) => [lang, high]))
  const page = await open('close', `<h1>Desk</h1><div class="row">${cases.map(([lang, high]) => `<div class="box" pic="robot" style="line-height: ${high}"><strong>Counter</strong>${`<p style="margin: 0">${words[lang].repeat(2)}</p>`.repeat(2)}</div>`).join('')}</div>`, SCREENS.phone)
  const seen = await page.evaluate(() => [...document.querySelectorAll('.row > .box')].map((host) => {
    const { right } = host.querySelector('.tb-pic').getBoundingClientRect(), range = document.createRange()
    return [...host.querySelectorAll('p')].map((p) => {
      range.selectNodeContents(p)
      return [...new Set([...range.getClientRects()].map((r) => (r.left < right - 1 ? 'under' : 'beside')))].join(' and ')
    })
  }))
  assert.deepEqual(seen.map((at, i) => [...cases[i], ...at]), cases.map((one) => [...one, 'beside', 'under']))
  await page.close()
})

test('what stands under a row in a group does not touch it, unless a height that was written has no room', { timeout: 60000 }, async () => {
  const boxes = (...ids) => ids.map((id) => `<div class="box" id="${id}" style="height: 50px">${id}</div>`).join('')
  const source = `<h1>Shop</h1><div class="group"><h3>Back room</h3><div class="row">${boxes('a', 'b')}</div><div class="note" id="n">Open on Sunday?</div><div class="row">${boxes('c')}</div><div class="row">${boxes('d')}</div></div><div style="height: 230px">${boxes('e', 'f', 'g', 'h')}</div>`
  for (const screen of Object.values(SCREENS)) {
    const page = await open('under', source, screen)
    const r = Object.fromEntries(await Promise.all([...'abncdefgh'].map(async (id) => [id, await box(page, `#${id}`)])))
    const gaps = ['bn', 'nc', 'cd', 'ef', 'fg', 'gh'].map(([x, y]) => Math.round(r[y].top - r[x].bottom))
    assert.deepEqual(gaps, [24, 24, 24, 0, 0, 0])
    assert.equal((await problems(page)).filter((p) => /touch/.test(p)).length, 3)
    await page.close()
  }
})

test('what stands under a note keeps its 24px, whatever is in it, and parts that were joined on purpose stay joined', { timeout: 60000 }, async () => {
  const note = '<div class="note">Open on Sunday?</div>', card = '<div class="box">Shelf</div>'
  const under = {
    pics: '<div class="row" id="pics"><div pic="person">Ana</div><div pic="person">Ben</div></div>',
    own: '<div class="row" id="own"><div style="border: 1px solid">Counter</div></div>',
    boxes: `<div class="col" id="boxes">${card}${card}</div>`,
    plain: '<div class="col" id="plain"><div style="border: 1px solid">Counter</div></div>',
    deep: `<div class="row" id="deep"><div class="col">${card}${card}</div></div>`,
  }
  const cells = (id) => `<div class="grid" id="${id}" style="margin: 0; gap: 0; grid-template-columns: 1fr 1fr">${card}${card}</div>`
  const source = `<h1>Shop</h1>${Object.values(under).map((part) => `<div class="group">${note}${part}</div>`).join('')}${note}${under.boxes.replace('boxes', 'outside')}<h2>Shelves</h2>${cells('g1')}${cells('g2')}<div class="group"><div class="row" id="r1" style="gap: 0">${card}</div><div class="row" id="r2" style="gap: 0">${card}</div></div><div class="group">${card}<div class="row" id="r3" style="margin: 0">${card}</div></div>`
  for (const screen of Object.values(SCREENS)) {
    const page = await open('under-note', source, screen)
    const gaps = await page.evaluate((ids) => ids.map((id) => {
      const el = document.getElementById(id)
      return Math.round(el.getBoundingClientRect().top - el.previousElementSibling.getBoundingClientRect().bottom)
    }), [...Object.keys(under), 'outside', 'g2', 'r2', 'r3'])
    assert.deepEqual(gaps, [24, 24, 24, 24, 24, 24, 0, 0, 0])
    assert.deepEqual((await problems(page)).filter((p) => /touch/.test(p)), [])
    await page.close()
  }
})

test('bars of nothing, bars that grow in and charts that were made small are not reported', { timeout: 60000 }, async () => {
  const source = `<style>.bar { height: 14px; background: #3f78bd } .in { animation: in 60s linear both } .wide { animation: wide 60s linear both } @keyframes in { from { transform: scaleX(0) } } @keyframes wide { from { width: 0 } } .in, .wide { animation-play-state: paused }</style><h1>Parcels</h1><div><div class="bar in"></div></div><div><div class="bar wide"></div></div><div style="display: flex"><div class="bar" style="flex: 0"></div></div><table><tr><td style="width: 90px">${parcels('cell')}</td><td>Counter</td></tr></table><div class="row"><div style="width: 90px">${parcels('small')}</div><div class="box">Counter</div></div><div style="display: grid; grid-template-columns: repeat(12, 1fr)"><div>${parcels('one')}</div></div>`
  const page = await open('meant', source)
  assert.deepEqual((await problems(page)).filter((p) => /px wide/.test(p)), [])
  await page.close()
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

const work = (from, to, words) => `<span style="--from: ${from}; --to: ${to}">${words}</span>`
/** For each lane, how far its name runs on under the work, and where the work starts and ends on the axis. */
const lanes = (page, id, span) => page.evaluate(([id, span]) => {
  const all = document.getElementById(id), { left, right } = all.getBoundingClientRect()
  return [...all.querySelectorAll(':scope > :not(.tb-ticks, .tb-now)')].map(({ children: [name, ...work] }) => {
    const start = name.getBoundingClientRect().left + name.clientWidth, unit = (right - start) / span
    return { name: name.textContent, under: name.scrollWidth - name.clientWidth, column: Math.round(start - left), at: work.map((el) => [el.getBoundingClientRect().left, el.getBoundingClientRect().right].map((x) => Math.round((x - start) / unit * 10) / 10)) }
  })
}, [id, span])

test('a long word in the name of a lane is not covered by the work, which stays on its days', { timeout: 60000 }, async () => {
  const rows = `<div><b>Staff training, 3 afternoons</b>${work(0, 2, 'learn the till')}</div><div><b>Transportation</b>${work(0, 4, 'two vans')}${work(4, 6, 'one van')}</div><div><b>Shop</b>${work(3, 6, 'open')}</div>`
  const source = `<h1>Move</h1><tb-lanes id="plain" style="--span: 6">${rows}</tb-lanes><div class="group"><tb-lanes id="dates" arrows ticks="Apr(1w 2w) May(1w 2w) Jun(1w 2w)" now="1.5 today">${rows}</tb-lanes></div>`
  for (const [screen, width] of [['wide', 1280], ['half', 800], ['phone', 390]]) {
    const page = await open(`names-${screen}`, source, { viewport: { width, height: 800 } })
    for (const id of ['plain', 'dates']) {
      const found = await lanes(page, id, 6)
      assert.deepEqual(found.map(({ name, under, at }) => [name, under, at]), [['Staff training, 3 afternoons', 0, [[0, 2]]], ['Transportation', 0, [[0, 4], [4, 6]]], ['Shop', 0, [[3, 6]]]], `${id} at ${width}px`)
    }
    assert.deepEqual(await problems(page), [])
    await page.close()
  }
})

test('a word too long for a short chevron stands under it and does not run past the tip', { timeout: 60000 }, async () => {
  const source = `<h1>Move</h1><tb-lanes id="a" arrows ticks="Feb(1w 2w 3w 4w) Mar(1w 2w 3w 4w 5w) Apr(1w 2w 3w 4w)"><div><b>Staff</b>${work(6, 7, 'afternoon 1')}${work(7, 8, 'afternoon 2')}${work(8, 9, 'one two')}</div></tb-lanes>`
  const page = await open('long-word', source)
  const found = await page.evaluate(() => [...document.querySelectorAll('#a .tb-words')].map((words) => {
    const bar = words.parentElement.getBoundingClientRect(), r = words.getBoundingClientRect()
    return [words.textContent, r.top >= bar.top + 32 ? 'under' : r.right <= bar.right - 5 ? 'inside' : 'cut']
  }))
  assert.deepEqual(found, [['afternoon 1', 'under'], ['afternoon 2', 'under'], ['one two', 'inside']])
  assert.deepEqual(await problems(page), [])
  await page.close()
})

test('the name of a lane does not touch the work beside it, and takes no more room where nothing is beside it', { timeout: 60000 }, async () => {
  const plan = (id, from) => `<section><tb-lanes id="${id}" style="--span: 6"><div><b>Request A</b>${work(from, 4, 'reads')}</div><div><b>Shop</b>${work(2, 6, 'sells')}</div></tb-lanes></section>`
  for (const [screen, width] of [['wide', 1280], ['phone', 390]]) {
    const page = await open(`touch-${screen}`, `<h1>One copy</h1>${plan('beside', 0)}${plan('apart', 1)}`, { viewport: { width, height: 800 } })
    const [beside, apart] = await page.evaluate(() => ['beside', 'apart'].map((id) => {
      const name = document.querySelector(`#${id} b`), words = document.createRange()
      words.selectNodeContents(name)
      return { gap: Math.round(name.nextElementSibling.getBoundingClientRect().left - words.getBoundingClientRect().right), column: name.offsetWidth }
    }))
    assert.equal(beside.gap >= 6, true, `${beside.gap}px between the name and the work at ${width}px`)
    assert.equal(apart.column, 72)
    await page.close()
  }
})

test('long words go under the chevrons of a slide only where the schedule then still fits', { timeout: 60000 }, async () => {
  const lanes = (count) => Array.from({ length: count }, (_, i) => `<div><b>Team ${i + 1}</b>${work(0, 2, 'requirements')}${work(2, 4, 'documentation 1')}${work(4, 6, 'implementation')}${work(6, 8, 'review')}</div>`).join('')
  const slide = (count) => `<tb-slide><h2>Move</h2><tb-lanes arrows ticks="Apr(1w 2w 3w 4w) May(1w 2w 3w 4w) Jun(1w 2w 3w 4w)">${lanes(count)}</tb-lanes><tb-band>Ready in June</tb-band><small>An example</small></tb-slide>`
  const under = {}
  for (const count of [2, 4]) {
    const page = await open(`chevrons-${count}`, slide(count), { viewport: { width: 1000, height: 700 } })
    assert.deepEqual(await problems(page), [], `${count} lanes`)
    const [band, source] = [await box(page, 'tb-band'), await box(page, 'tb-slide > small')]
    assert.equal(band.bottom <= source.top, true, `the band of ${count} lanes ends at ${band.bottom}, the source starts at ${source.top}`)
    under[count] = await page.locator('.tb-short').count()
    await page.close()
  }
  assert.deepEqual(under, { 2: 6, 4: 0 })
})

test('only the words of a name count as near the work, and they keep their distance in the wider column', { timeout: 60000 }, async () => {
  const plan = (id, ...names) => `<section><tb-lanes id="${id}" arrows ticks="Apr May Jun">${names.map((name) => `<div>${name}${work(0, 1, 'asks')}</div>`).join('')}</tb-lanes></section>`
  const page = await open('name-parts', `<h1>Move</h1>${plan('pic', '<b pic="person">Shop</b>', '<b>Van</b>')}${plan('block', '<div><div>Shop</div><small style="display: block">north</small></div>')}${plan('wraps', '<b>営業チームの担当者</b>', '<b>Web担当者たち</b>')}`)
  const found = await page.evaluate(() => Object.fromEntries(['pic', 'block', 'wraps'].map((id) => {
    const names = [...document.querySelectorAll(`#${id} > :not(.tb-ticks) > :first-child`)]
    const gaps = names.map((name) => {
      const words = document.createRange()
      words.selectNodeContents([...name.childNodes].findLast((n) => n.nodeType === 3) ?? name)
      return name.nextElementSibling.getBoundingClientRect().left - Math.max(...[...words.getClientRects()].map((r) => r.right))
    })
    return [id, { column: names[0].offsetWidth, near: gaps.some((gap) => gap < 6) }]
  })))
  assert.equal(found.pic.column, 72)
  assert.equal(found.block.column, 72)
  assert.equal(found.wraps.near, false, 'a name that wraps stays clear of the work')
  await page.close()
})

test('two schedules under each other keep one axis when a name in one of them is long', { timeout: 60000 }, async () => {
  const plan = (id, name) => `<tb-lanes id="${id}" arrows ticks="Apr May Jun"><div><b>${name}</b>${work(0, 2, 'by van')}</div></tb-lanes>`
  const page = await open('one-axis', `<h1>Move</h1><h2>Now</h2>${plan('now', 'Packing')}<h2>Later</h2>${plan('later', 'Transportation')}`)
  const [[now], [later]] = [await lanes(page, 'now', 3), await lanes(page, 'later', 3)]
  assert.equal(later.under, 0)
  assert.equal(now.column, later.column)
})

test('names of lanes take no room where they fit, where a width was written, or where months would run into each other', { timeout: 60000 }, async () => {
  const plan = (name, ticks, style = '') => `<h1>Move</h1><tb-lanes id="a" arrows ticks="${ticks}" style="${style}"><div><b>${name}</b>${work(0, 2, 'by van')}</div></tb-lanes>`
  for (const [slug, source, column] of [['fits', plan('The shop in town', 'Apr May Jun'), 72], ['written', plan('Transportation', 'Apr May Jun', '--name: 5em'), 80], ['months', plan('Transportation', 'August October November'), 72]]) {
    const page = await open(`room-${slug}`, source, SCREENS.phone)
    assert.equal((await lanes(page, 'a', 3))[0].column, column, slug)
    await page.close()
  }
})

test('today and the months stay in line with the work where the lanes have columns of their own', { timeout: 60000 }, async () => {
  const source = `<style>.own > :not(.tb-ticks, .tb-now) { grid-template-columns: 4.5em repeat(12, minmax(0, 1fr)) }</style><h1>Move</h1><tb-lanes class="own" arrows ticks="Apr(1w 2w 3w 4w) May(1w 2w 3w 4w) Jun(1w 2w 3w 4w)" now="4 today"><div><b>Request A</b>${work(0, 4, 'reads')}<span id="may" style="--from: 4; --to: 8">writes</span></div></tb-lanes>`
  for (const width of [1200, 390]) {
    const page = await open(`own-columns-${width}`, source, { viewport: { width, height: 800 } })
    const work = (await box(page, '#may')).left, today = (await box(page, '.tb-now')).left
    assert.equal(Math.abs(today - work) < 1, true, `today is ${Math.round(today - work)}px from the work of that day at ${width}px`)
    await page.close()
  }
})

test('one moment on a plain time axis is a diamond at its time, its words beside it and on nothing else', { timeout: 60000 }, async () => {
  const lane = (name, ...work) => `<div><b>${name}</b>${work.join('')}</div>`, bar = (from, to, words) => `<span style="--from: ${from}; --to: ${to}">${words}</span>`, moment = (at, words) => `<span class="moment" data-at="${at}" style="--at: ${at}">${words}</span>`
  const rows = lane('Orders', `<span style="--from: 0; --to: 4; --at: 2">taken</span>`, bar(4, 9, 'refused'), moment(9, 'taken again')) + lane('Shop', moment(6.5, 'stops the van until somebody has looked at it'), moment(8, 'starts it again')) + lane('Driver', moment(0, 'leaves'), moment(12, 'home'))
  const source = `<h1>One night</h1><tb-lanes style="--span: 12">${rows}</tb-lanes><div class="group"><tb-lanes style="--span: 12">${rows}</tb-lanes></div>`
  for (const width of [1280, 700, 390]) {
    const page = await open(`moments-${width}`, source, { viewport: { width, height: 900 } })
    const found = await page.evaluate(() => [...document.querySelectorAll('tb-lanes')].flatMap((lanes) => {
      const axis = lanes.getBoundingClientRect(), name = parseFloat(getComputedStyle(lanes).getPropertyValue('--name')) || 72 // 4.5em
      const words = [...lanes.querySelectorAll('b, span')].filter((el) => !el.querySelector('span')).map((el) => {
        const range = document.createRange()
        range.selectNodeContents(el)
        return { text: el.textContent, r: range.getBoundingClientRect() }
      })
      return [
        ...[...lanes.querySelectorAll('.moment')].flatMap((el) => {
          const r = el.getBoundingClientRect(), x = axis.left + name + ((axis.width - name) * el.dataset.at) / 12
          return Math.abs((r.left + r.right) / 2 - x) > 1 ? [`"${el.textContent}" is ${Math.round((r.left + r.right) / 2 - x)}px off`] : []
        }),
        ...words.flatMap((a, i) => words.slice(i + 1).filter((b) => a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 1 && b.r.top < a.r.bottom - 1).map((b) => `"${a.text}" lies on "${b.text}"`)),
        ...words.filter((a) => a.r.left < axis.left - 1 || a.r.right > axis.right + 1).map((a) => `"${a.text}" leaves the axis`),
      ]
    }))
    assert.deepEqual(found, [], `at ${width}px`)
    assert.ok((await box(page, 'tb-lanes span >> nth=0')).width > 60, 'work with --from and --to stays a bar')
    assert.deepEqual(await problems(page), [], `at ${width}px`)
    await page.close()
  }
})

test('work that the board puts somewhere itself stays there as a bar, whatever --at it has', { timeout: 60000 }, async () => {
  const lanes = (own, at) => `<h1>Round</h1><tb-lanes style="--span: 12"><div style="position: relative; ${at}"><b>Van</b><span id="work" style="${own}">loads</span></div></tb-lanes>`
  for (const [i, own] of ['grid-column: 10 / span 2', 'position: absolute; left: 60%; top: 0'].entries()) for (const [width, screen] of Object.entries(SCREENS)) {
    const places = []
    for (const [j, source] of [lanes(own, ''), lanes(`--at: 8; ${own}`, ''), lanes(own, '--at: 8')].entries()) {
      const page = await open(`own-place-${i}-${j}-${width}`, source, screen)
      places.push(await box(page, '#work'))
      await page.close()
    }
    assert.deepEqual(places.slice(1), [places[0], places[0]], `${own} on ${width}`)
  }
})

/** What is hard to read in the lanes: words cut in two or piled up, on each other or past the end of the axis, and bars that left their time. */
const hardToRead = (page) => page.evaluate(() => [...document.querySelectorAll('tb-lanes')].flatMap((lanes) => {
  const axis = lanes.getBoundingClientRect(), range = document.createRange(), found = [], words = []
  const rects = (node, from = 0, to = node.length) => { range.setStart(node, from); range.setEnd(node, to); return [...range.getClientRects()].filter((r) => r.width > 1) }
  const lines = (all) => new Set(all.map((r) => Math.round(r.bottom / 8))).size
  for (const el of lanes.querySelectorAll('b, span[style*="--from"]')) {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), all = []
    while (walk.nextNode()) {
      all.push(...rects(walk.currentNode))
      for (const m of walk.currentNode.data.matchAll(/[a-z0-9]+/gi)) if (lines(rects(walk.currentNode, m.index, m.index + m[0].length)) > 1) found.push(`"${m[0]}" is cut`)
    }
    if (lines(all) > 3) found.push(`"${el.textContent}" stands in a pile`)
    if (all.some((r) => r.left < axis.left - 1 || r.right > axis.right + 1)) found.push(`"${el.textContent}" leaves the axis`)
    words.push(...all.map((r) => ({ el, r })))
    if (!el.matches('b')) {
      const r = el.getBoundingClientRect(), [from, to, name] = [...['--from', '--to'].map((n) => Number(el.style.getPropertyValue(n))), lanes.querySelector('b').getBoundingClientRect().right], unit = (axis.right - name) / 12
      // A bar is never narrower than its padding and its border, 12px.
      if (Math.abs(r.left - name - from * unit) > 1 || Math.abs(r.width - Math.max(12, (to - from) * unit)) > 1) found.push(`"${el.textContent}" left its time`)
    }
  }
  for (const [i, a] of words.entries()) for (const b of words.slice(i + 1)) if (a.el !== b.el && a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 2 && b.r.top < a.r.bottom - 2) found.push(`"${a.el.textContent}" lies on "${b.el.textContent}"`)
  return found
}))
const narrowBars = `<tb-lanes style="--span: 12">
  <div><b>Buyer A</b>${work(0, 0.5, '1 row changed: confirmed')}${work(0.5, 6, 'pays')}${work(11, 12, 'unchangeable')}</div>
  <div><b>Shop</b>${work(1, 2, '注文を取り消す')}${work(2, 3, '<strong>21:04</strong> tries again')}${work(11.5, 12, 'waits until the other order is through, then looks at the shelf again')}</div>
</tb-lanes>`

for (const [name, width] of [['a pc', 1280], ['a phone', 390]]) test(`words that have no room in a bar stand whole under it, and the bar stays at its time, on ${name}`, { timeout: 60000 }, async () => {
  const page = await open(`narrow-bars-${width}`, `<h1>One order</h1>${narrowBars}<div class="group">${narrowBars}</div>`, { viewport: { width, height: 800 } })
  assert.deepEqual(await hardToRead(page), [])
  assert.deepEqual(await problems(page), [])
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
  await page.close()
})

test('words that left a dark bar can be read where they stand, also those with a colour of their own', { timeout: 60000 }, async () => {
  const dark = (from, words) => `<span style="--from: ${from}; --to: ${from + 1}; background: #14315c">${words}</span>`
  const source = `<h1>One order</h1><tb-lanes style="--span: 12"><div><b>Shop</b>${dark(0, '<b id="white" style="color: #fff">cancelled</b>')}${dark(3, '<span id="badge" style="background: #14315c; color: #fff">cancelled</span>')}${work(6, 7, 'money <span id="red" style="color: #a3322a">refunded</span>')}</div></tb-lanes>`
  const page = await open('dark-bars', source, { viewport: { width: 390, height: 800 } })
  const colour = (q) => page.locator(q).evaluate((el) => getComputedStyle(el).color)
  assert.equal(await page.locator('.tb-under').count(), 3)
  assert.equal(await colour('#white'), await colour('h1'))
  assert.equal(await colour('#badge'), 'rgb(255, 255, 255)', 'it brings its own ground')
  assert.equal(await colour('#red'), 'rgb(163, 50, 42)', 'it can be read here as well')
  await page.close()

  // Back in the bar, the words have the colour that was written.
  const outer = await browser.newPage({ viewport: { width: 390, height: 800 } })
  await outer.goto(`${base}/dark-bars`)
  const frame = await (await outer.waitForSelector('iframe')).contentFrame()
  await frame.waitForSelector('.tb-under #white')
  await outer.setViewportSize({ width: 1280, height: 800 })
  await frame.waitForFunction(() => !document.querySelector('.tb-under'), null, { timeout: 5000 })
  assert.equal(await frame.locator('#white').evaluate((el) => getComputedStyle(el).color), 'rgb(255, 255, 255)')
  await outer.close()
})

test('words under a chevron or beside a diamond can be read on the paper, whatever colour they had on the chevron', { timeout: 60000 }, async () => {
  const own = (from, style, words) => `<span style="--from: ${from}; --to: ${from + 1}; ${style}">${words}</span>`
  const source = `<h1>Move</h1><tb-lanes arrows ticks="Feb(1w 2w 3w 4w) Mar(1w 2w 3w 4w 5w) Apr(1w 2w 3w 4w)">
    <div><b>Staff</b>${own(0, '', 'plain words')}${own(3, 'color: #fff', 'afternoon 1')}${own(6, '', '<b style="color: #fff">afternoon 2</b>')}${own(9, '', '<i style="background: #14315c; color: #fff">badge here</i>')}</div>
    <div><b>Shop</b>${own(0, '--t: #ffd54a; color: #222', 'yellow ground')}<span style="--at: 5; color: #fff">opens</span><span style="--at: 9"><b style="color: #fff">closes</b></span></div></tb-lanes>`
  const colours = (page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll(':is(.tb-short, .tb-mark) > .tb-words')].map((el) => [el.textContent, getComputedStyle(el.firstElementChild ?? el).color])))
  const white = 'rgb(255, 255, 255)'
  for (const width of [1200, 390]) {
    const light = await open(`chevron-colours-${width}`, source, { viewport: { width, height: 800 } }), found = await colours(light), tone = found['plain words']
    assert.deepEqual(found, { 'plain words': tone, 'afternoon 1': tone, 'afternoon 2': tone, 'badge here': white, 'yellow ground': 'rgb(34, 34, 34)', opens: tone, closes: tone }, `${width}px`)
    assert.notEqual(tone, white)
    await light.close()
    const dark = await open(`chevron-colours-${width}`, null, { viewport: { width, height: 800 }, colorScheme: 'dark' }), there = await colours(dark)
    assert.deepEqual([there['afternoon 1'], there['yellow ground'], there.opens], [white, 'rgb(255, 213, 74)', white], `${width}px in the dark`)
    await dark.close()
  }
})

test('a part with a ground of its own keeps its colour when the words around it lose theirs', { timeout: 60000 }, async () => {
  const words = 'cancelled <i style="background: #14315c">refunded</i>'
  const source = `<h1>Move</h1><tb-lanes style="--span: 12"><div><b>Shop</b><span style="--from: 0; --to: 1; background: #14315c"><b style="color: #fff">${words}</b></span></div></tb-lanes>
    <tb-lanes arrows ticks="Apr May Jun" style="--span: 12"><div><b>Shop</b><span style="--from: 0; --to: 1; color: #fff">${words}</span><span style="--from: 6; --to: 7"><b style="color: #fff">${words}</b></span></div></tb-lanes>`
  const page = await open('grounds', source, { viewport: { width: 390, height: 800 } })
  const white = 'rgb(255, 255, 255)', found = await page.evaluate(() => [...document.querySelectorAll('.tb-words i')].map((el) => [getComputedStyle(el).color, getComputedStyle(el.parentElement).color]))
  assert.equal(found.length, 3)
  assert.deepEqual(found.map(([badge, around]) => [badge === white, around === white]), [[true, false], [true, false], [true, false]])
  await page.close()
})

test('a colour without numbers in a narrow bar does not stop the board', { timeout: 60000 }, async () => {
  talkboard.store.show('no-numbers', { source: `<h1>Move</h1><tb-lanes style="--span: 12"><div><b>Shop</b>${work(0, 1, '<b style="color: color(srgb none none none)">cancelled</b>')}</div></tb-lanes>`, title: 'no-numbers' })
  const page = await browser.newPage({ viewport: { width: 390, height: 800 } })
  await page.goto(`${base}/frame/no-numbers/1`)
  const ready = await page.waitForSelector('html[data-ready]', { state: 'attached', timeout: 8000 }).then(() => true, () => false)
  assert.equal(ready, true)
  await page.close()
})

test('words stay in their bar where they would push a slide over its source line', { timeout: 60000 }, async () => {
  const slide = (height) => `<tb-slide><h2>One order</h2><div class="box" style="flex: none; height: ${height}px">Shelf</div><tb-lanes style="--span: 12"><div><b>Shop</b>${work(0, 1, 'cancelled')}${work(1, 6, 'packs')}</div><div><b>Van</b>${work(0, 1, 'unchangeable')}${work(1, 6, 'drives')}</div></tb-lanes><small>An example</small></tb-slide>`
  const under = {}
  for (const height of [130, 226, 238]) {
    const page = await open(`full-slide-${height}`, slide(height), { viewport: { width: 1040, height: 700 } })
    assert.deepEqual(await problems(page), [], `${height}px`)
    under[height] = await page.locator('.tb-under').count()
    await page.close()
  }
  assert.deepEqual(under, { 130: 2, 226: 0, 238: 0 })
})

test('a bar that was written from top to bottom keeps its words', { timeout: 60000 }, async () => {
  const page = await open('upright', '<h1>注文</h1><tb-lanes style="--span: 12"><div><b>店</b><span style="--from: 0; --to: 1; writing-mode: vertical-rl">注文を取り消して倉庫に戻す</span></div></tb-lanes>', { viewport: { width: 390, height: 800 } })
  assert.equal(await page.locator('.tb-under').count(), 0)
  assert.ok((await box(page, 'tb-lanes span')).height > 150)
  await page.close()
})

test('words go back into their bar when there is room, and lanes that fit or that the board laid out itself stay as they are', { timeout: 60000 }, async () => {
  const lanes = (...rows) => `<h1>One order</h1><tb-lanes style="--span: 12">${rows.map((row) => `<div><b>Shop</b>${row}</div>`).join('')}</tb-lanes>`
  const under = (page) => page.evaluate(() => [...document.querySelectorAll('.tb-under, .tb-low, tb-lanes [style*="grid-row"]')].map((el) => el.id || el.textContent))
  const own = {
    fits: lanes(work(0, 6, 'takes the order') + work(6, 12, 'packs it')),
    rows: lanes('<span style="--from: 0; --to: 1; grid-area: 2 / 2">cancelled</span>'),
    joined: `${lanes('<span id="a" style="--from: 0; --to: 1">cancelled</span>', '<span id="b" style="--from: 6; --to: 12">packs it</span>')}<tb-link from="a" to="b"></tb-link>`,
    high: `<h1>One order</h1><div style="height: 64px">${lanes(Array.from({ length: 6 }, (_, i) => work(i, i + 1, 'cancelled')).join('')).slice(18)}</div>`,
  }
  for (const [slug, source] of Object.entries(own)) {
    const page = await open(`as-it-was-${slug}`, source, SCREENS.phone)
    assert.deepEqual((await under(page)).filter((x) => slug !== 'rows' || !/Shop/.test(x) && x !== 'cancelled'), [], slug)
    await page.close()
  }

  talkboard.store.show('room-again', { source: `<h1>One order</h1>${narrowBars.replace('1 row changed: confirmed', 'ok')}`, title: 'room-again' })
  const visit = async (width) => {
    const page = await browser.newPage({ viewport: { width, height: 800 } })
    await page.goto(`${base}/room-again`)
    await page.frameLocator('iframe').locator('html[data-ready]').waitFor({ state: 'attached' })
    return page
  }
  const places = (page) => page.frameLocator('iframe').locator('body').evaluate(async () => {
    for (let i = 0; i < 6; i++) await (i === 3 ? document.fonts.ready : new Promise((r) => requestAnimationFrame(r)))
    return [...document.querySelectorAll('tb-lanes b, tb-lanes [style*="--from"], .tb-words')].map((el) => [el.textContent, el.className, ...Object.values(el.getBoundingClientRect().toJSON()).slice(0, 4).map(Math.round)].join(' '))
  })
  const page = await visit(390), fresh = await visit(1280)
  const narrow = await places(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.waitForFunction((width) => document.querySelector('iframe').clientWidth === width, await fresh.evaluate(() => document.querySelector('iframe').clientWidth))
  const wide = await places(page)
  assert.deepEqual(wide, await places(fresh))
  assert.ok(wide.filter((x) => /tb-under/.test(x)).length < narrow.filter((x) => /tb-under/.test(x)).length, 'some words went back')
})

test('words of a diamond too long for either side break into lines, and are one line again when there is room', { timeout: 60000 }, async () => {
  const source = '<h1>Move</h1><tb-lanes arrows ticks="Mon Tue Wed Thu"><div><b>Warehouse</b><span id="day" style="--at: 2">back on the road with a new driver</span></div><div><b>Shop</b><span style="--from: 0; --to: 4">open</span></div></tb-lanes>'
  const phone = await open('long-moment', source, { viewport: { width: 390, height: 900 } })
  const [name, words] = [await box(phone, 'tb-lanes b >> nth=0'), await box(phone, '#day .tb-words')]
  assert.ok(words.left >= name.left, `the words start ${name.left - words.left}px before the lane`)
  assert.ok(words.left >= name.right || words.top >= name.bottom || words.bottom <= name.top, 'the name of the lane stays free')
  assert.deepEqual(await problems(phone), [])
  await phone.close()

  const page = await browser.newPage({ viewport: { width: 390, height: 900 } })
  await page.goto(`${base}/long-moment`)
  const frame = await (await page.waitForSelector('iframe')).contentFrame()
  await frame.waitForSelector('html[data-ready]', { state: 'attached' })
  const lines = (many) => frame.waitForFunction((many) => document.querySelector('#day .tb-words').getBoundingClientRect().height > 30 === many, many, { timeout: 5000 })
  await lines(true)
  await page.setViewportSize({ width: 1280, height: 900 })
  await lines(false)
  await page.close()
})

test('words that were measured before their typeface came are measured again', { timeout: 60000 }, async () => {
  const words = 'bring back what was not used'
  const first = await open('late-letters', `<h1>Move</h1><tb-lanes arrows ticks="Apr May Jun"><div><b>Shop</b>${work(2, 3, words)}</div></tb-lanes>`, { viewport: { width: 420, height: 800 } })
  const at = (page) => page.locator('tb-lanes .tb-words').evaluate((el) => Math.round(el.getBoundingClientRect().left))
  const right = await at(first)
  await first.close()
  // A browser asks for the typeface only when the words are laid out, and a frame can open before it has a place on the page.
  const page = await browser.newPage({ viewport: { width: 800, height: 800 } })
  await page.goto(`${base}/late-letters`)
  await page.evaluate(() => {
    const late = Object.assign(document.createElement('iframe'), { id: 'late', src: '/frame/late-letters/1' })
    late.setAttribute('sandbox', 'allow-scripts')
    late.style.cssText = 'position: fixed; inset: 0 auto auto 0; border: 0; display: none'
    document.body.append(late)
  })
  const frame = await (await page.waitForSelector('#late', { state: 'attached' })).contentFrame()
  await frame.waitForSelector('html[data-ready]', { state: 'attached' })
  await page.evaluate(() => Object.assign(document.querySelector('#late').style, { display: 'block', width: '420px', height: '800px' }))
  await frame.waitForFunction(() => innerWidth === 420 && [...document.fonts].some((f) => f.status === 'loaded'))
  await frame.evaluate(async () => { for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r)) })
  assert.equal(await at(frame), right)
  await page.close()
})

test('slides drawn before their frame had its size look the same as slides that were opened at once', { timeout: 60000 }, async () => {
  talkboard.store.show('unplaced', { source: `<tb-slide name="A draft with a name so long that it needs two lines over the slide, and then some more words"><h2>Rain</h2><div class="row"><div class="box" id="dry">Dry: 1 day</div><div class="box" id="wet">Rain: 2 days</div></div><tb-link from="dry" to="wet">becomes</tb-link>
<div class="row"><div pic="person" id="Ana">Ana</div><div pic="person" id="Ben">Ben</div></div><tb-link from="Ana" to="Ben" carry="letter"></tb-link></tb-slide>
<tb-slide><h2>Van</h2><pre class="mermaid">flowchart LR\n  a[Van] --> b[Door]</pre></tb-slide>`, title: 'unplaced' })
  for (const screen of Object.values(SCREENS)) {
    const looks = []
    for (const first of ['', 'width: 0 !important; height: 0 !important', 'width: 300px !important']) {
      const page = await browser.newPage(screen)
      await page.addInitScript((css) => {
        if (window !== top) return
        const sheet = new CSSStyleSheet()
        sheet.replaceSync(`iframe { ${css} }`)
        document.adoptedStyleSheets = [sheet]
      }, first)
      await page.goto(`${base}/unplaced`)
      const frame = await (await page.waitForSelector('iframe', { state: 'attached' })).contentFrame()
      await frame.waitForSelector('html[data-ready]', { state: 'attached' })
      await page.evaluate(() => (document.adoptedStyleSheets = []))
      await page.waitForTimeout(500)
      looks.push(await frame.evaluate(() => [...document.querySelectorAll('#tb-board *')].map((el) => [el.tagName, el.id, ...Object.values(el.getBoundingClientRect().toJSON()).map(Math.round)].join(' '))))
      await page.close()
    }
    assert.ok(looks[0].length > 30)
    assert.deepEqual(looks[1], looks[0], 'no size at first')
    assert.deepEqual(looks[2], looks[0], 'narrow at first')
  }
})

test('a schedule looks the same after the window was narrower as it does when it is opened', { timeout: 60000 }, async () => {
const words = ['take it all back', 'bring back the rest', 'bring back what is left', 'bring back what was not used']
  const source = `<h1>Move</h1><tb-lanes arrows ticks="Apr May Jun">${words.map((w) => `<div><b>Shop</b>${work(2, 3, w)}</div>`).join('')}</tb-lanes>`
  talkboard.store.show('resized', { source, title: 'resized' })
  const visit = async (width) => {
    const page = await browser.newPage({ viewport: { width, height: 800 } })
    await page.goto(`${base}/resized`)
    await page.frameLocator('iframe').locator('html[data-ready]').waitFor({ state: 'attached' })
    return page
  }
  const places = (page) => page.frameLocator('iframe').locator('body').evaluate(async () => {
    for (let i = 0; i < 6; i++) await (i === 3 ? document.fonts.ready : new Promise((r) => requestAnimationFrame(r)))
    return [...document.querySelectorAll('tb-lanes b, tb-lanes .tb-words')].map((el) => {
      const r = el.getBoundingClientRect()
      return [el.textContent, el.parentElement.className, ...[r.left, r.top, r.width, r.height].map(Math.round)].join(' ')
    })
  })
  const page = await visit(390)
  for (const width of [420, 460, 520, 800]) {
    const fresh = await visit(width)
    await page.setViewportSize({ width: 390, height: 800 })
    await places(page)
    await page.setViewportSize({ width, height: 800 })
    await page.waitForFunction((width) => document.querySelector('iframe').clientWidth === width, await fresh.evaluate(() => document.querySelector('iframe').clientWidth))
    assert.deepEqual(await places(page), await places(fresh), `${width}px`)
    await fresh.close()
  }
})

const TALK = `<h1>A library</h1><pre class="mermaid">
sequenceDiagram
  participant R as Reader
  participant LibrarySite
  participant C as 予約の受付係
  participant M as Mail
  R->>LibrarySite: reserve a book for the weekend
  LibrarySite->>LibrarySite: looks for a copy
  LibrarySite->>M: tell the reader
  rect rgb(220, 240, 220)
  C->>R: 受け取れる日を知らせる
  end
  alt nobody brings one back
    M-->>R: wait
  else one is back
    M-->>LibrarySite: sent on Friday
  end
</pre>`
const talk = (scope) => scope.evaluate(() => {
  const holder = document.querySelector('div.mermaid'), { problems, objects } = globalThis.talkboardCheck()
  return { shows: Math.round((holder.clientWidth / holder.scrollWidth) * 100), problems: problems.map((p) => p.message), names: objects.map((o) => `${o.key} ${o.label}`).sort() }
})

/** The names of the words that look different once the lifelines are gone. */
const struck = async (page, keys) => {
  const shots = () => keys.reduce(async (done, key) => {
    const { x, y, width, height } = await box(page, `[data-tb="${key}"]`) // one pixel in, as a picture takes whole pixels
    return [...await done, (await page.screenshot({ fullPage: true, clip: { x, y: y + 1, width, height: height - 2 } })).toString('base64')]
  }, [])
  const before = await shots()
  await page.addStyleTag({ content: '.actor-line { visibility: hidden; }' })
  const after = await shots()
  return keys.filter((_, i) => before[i] !== after[i])
}

test('who says what to whom fits a phone, and no line runs through the words', { timeout: 60000 }, async () => {
  const pages = [await open('talk', TALK), await open('talk', '', SCREENS.phone)]
  const [pc, phone] = [await talk(pages[0]), await talk(pages[1])]
  assert.deepEqual([pc.shows, pc.problems, phone.shows, phone.problems], [100, [], 100, []])
  assert.deepEqual(phone.names, pc.names, 'a comment finds its words at both widths')
  assert.ok(phone.names.includes('~reserve a book for the weekend reserve a book for the weekend'))
  for (const page of pages) assert.deepEqual(await struck(page, ['~looks for a copy', '~tell the reader', '~受け取れる日を知らせる']), [])
  // A name that is one long word is not cut: that drawing scrolls, as before.
  const long = await talk(await open('talk-long', TALK.replace('Mail', 'Internationalization'), SCREENS.phone))
  assert.ok(long.shows < 60 && long.problems.some((p) => /Only the left/.test(p)), JSON.stringify(long))
  for (const page of pages) await page.close()
})

test('who says what to whom fits a phone with conditions and names of common words, and no word is cut', { timeout: 60000 }, async () => {
  const shop = ['User', 'WebApp', 'API server', 'Database'], drawings = {
    alt: [shop, 'P1->>P2: ask for the orders', 'alt valid', 'P2->>P3: load them', 'else invalid', 'P2-->>P3: count the failure', 'end'],
    loop: [shop, 'loop every minute', 'P2->>P3: is the job done?', 'end'],
    three: [['Shop', 'Payments', 'Mail'], 'P0->>P1: charge the card', 'alt payment accepted', 'P1->>P2: send a receipt', 'else payment refused', 'P1-->>P0: say why', 'end'],
    opt: [shop, 'opt confirmation needed', 'P1->>P0: ask', 'end', 'P0->>P0: send a confirmation by mail'],
    six: [['Browser', 'Gateway', 'Auth service', 'Order service', 'Queue', 'Worker'], 'P0->>P1: place the order', 'P4->>P5: pick it up'],
    japanese: [['お客さん', '店の画面', '在庫の係', '配達'], 'alt 在庫がある', 'P1->>P2: 取り置きをお願いする', 'else 在庫がない場合', 'P1->>P2: 入荷の予定を聞く', 'end'],
  }
  await Promise.all(Object.entries(drawings).map(async ([name, [people, ...lines]]) => {
    const source = `<h1>Shop</h1><pre class="mermaid">\nsequenceDiagram\n${[...people.map((p, i) => `participant P${i} as ${p}`), ...lines].join('\n')}\n</pre>`
    const pc = await open(`talk-${name}`, source), phone = await open(`talk-${name}`, '', SCREENS.phone)
    const [wide, narrow] = [await talk(pc), await talk(phone)]
    assert.deepEqual([narrow.shows, narrow.problems], [100, []], name)
    assert.deepEqual(narrow.names, wide.names, 'a comment finds its words at both widths, and the agent gets the same ones')
    const seen = await phone.evaluate(() => {
      const edge = document.querySelector('div.mermaid svg').getBoundingClientRect()
      return [...document.querySelectorAll('div.mermaid text')].map((el) => ({ lines: [...el.querySelectorAll('tspan[x]')].map((l) => l.textContent), out: Math.round(Math.max(edge.left - el.getBoundingClientRect().left, el.getBoundingClientRect().right - edge.right)) }))
    })
    const written = new Set(source.match(/[\p{L}\p{N}]+/gu))
    if (name !== 'japanese') assert.deepEqual(seen.flatMap((t) => t.lines.flatMap((l) => l.match(/[\p{L}\p{N}]+/gu) ?? [])).filter((w) => !written.has(w)), [], `${name}: no word is cut`)
    else for (const words of ['[在庫がある]', '[在庫がない場合]']) assert.ok(narrow.names.some((n) => n.endsWith(` ${words}`)), narrow.names.join('\n'))
    assert.deepEqual(seen.filter((t) => t.out > 1), [], name)
    await Promise.all([pc.close(), phone.close()])
  }))
})

test('who says what to whom keeps its settings in narrow columns, and the wide ones where a slide has no room for more lines', { timeout: 60000 }, async () => {
  const lines = ['C->>W: choose three books and order them', 'W->>S: are these three books on the shelf', 'S-->>W: two are here, one comes on Friday', 'W-->>C: two come now, one comes later', 'C->>W: fine, send the two books first', 'W->>D: please pick up the parcel today', 'D-->>W: the van leaves the desk at four', 'W-->>C: your parcel is on the way to you']
  const order = (count, settings = '', inside = lines.slice(0, count)) => `<pre class="mermaid">\n${settings}sequenceDiagram\n  participant C as Customer\n  participant W as Web shop\n  participant S as Stock service\n  participant D as Delivery desk\n  ${inside.join('\n  ')}\n</pre>`
  const look = (page) => page.evaluate(() => [document.querySelectorAll('.actor-bottom').length, ...['rect.actor', 'rect.rect'].map((q) => getComputedStyle(document.querySelector(q)).fill)])
  const coloured = ['rect LightGoldenrodYellow', ...lines.slice(0, 3), 'end']
  for (const [name, settings] of [['directive', '%%{init: {"sequence": {"mirrorActors": false}, "themeVariables": {"actorBkg": "#ffe0b0"}}}%%\n'], ['front', '---\nconfig:\n  sequence:\n    mirrorActors: false\n  themeVariables:\n    actorBkg: "#ffe0b0"\n---\n']]) {
    const page = await open(`talk-${name}`, `<h1>Books</h1>${order(0, settings, coloured)}`, SCREENS.phone)
    assert.equal((await talk(page)).shows, 100, name)
    assert.deepEqual(await look(page), [0, 'rgb(255, 224, 176)', 'rgb(250, 250, 210)'], name)
    await page.close()
  }
  const slide = (count) => `<tb-slide><h2>Books</h2><div class="row"><div class="col">${order(count)}</div><div class="col"><p>The rest comes later.</p></div></div></tb-slide>`
  const [few, many] = [await talk(await open('talk-few', slide(3))), await talk(await open('talk-many', slide(8)))]
  assert.deepEqual([few.shows, few.problems], [100, []])
  assert.ok(many.shows < 100 && !many.problems.some((p) => /past its edge/.test(p)), JSON.stringify(many))
  // The edge of a box of participants runs through these words: no one colour is behind them.
  const edge = await open('talk-edge', '<h1>Shop</h1><pre class="mermaid">\nsequenceDiagram\n  box rgb(200,220,250) Shop\n  participant W as Web shop\n  participant S as Stock\n  end\n  participant M as Mail\n  W->>M: your parcel is on the way\n</pre>')
  assert.deepEqual(await struck(edge, ['~your parcel is on the way']), [])
  assert.equal(await edge.locator('.messageText').evaluate((el) => getComputedStyle(el).stroke), 'none')
})

const drawn = (...lines) => `<h1>Shop</h1><pre class="mermaid">\nsequenceDiagram\n${lines.join('\n')}\n</pre>`
const asked = ['P0->>P1: ask for the order', 'P1->>P2: look it up', 'P2-->>P0: here it is']

test('a name of several lines stands under the picture of who says it, clear of the picture and the lifeline', { timeout: 60000 }, async () => {
  const wrapped = drawn('actor P0 as Shop customer', 'participant P1 as Web shop', 'participant P2@{ "type": "entity" } as Order database', 'participant P3@{ "type": "database" } as Customer support desk', ...asked)
  const written = drawn('box rgb(200,220,250) Our side', 'actor P0 as Shop<br/>customer', 'end', 'participant P1 as Web shop', 'participant P2@{ "type": "control" } as Order<br/>data<br/>base', ...asked)
  for (const [slug, source, screen, count] of [['under-phone', wrapped, SCREENS.phone, 6], ['under-pc', written, SCREENS.pc, 4]]) {
    const page = await open(slug, source, screen)
    assert.deepEqual(await problems(page), [], slug)
    const names = await page.evaluate(() => {
      const edge = document.querySelector('div.mermaid svg').getBoundingClientRect().bottom, at = (el) => el.getBoundingClientRect()
      return [...document.querySelectorAll('.participant text.actor')].filter((t) => t.querySelectorAll('tspan[x]').length > 1).map((t) => {
        const line = t.closest('.actor-top') && at(t.closest('.participant').querySelector('.actor-line')), words = at(t)
        return { text: t.textContent, over: at(t.previousElementSibling).bottom - words.top, line: line ? words.bottom - line.top : 0, out: words.bottom - edge }
      })
    })
    assert.equal(names.length, count)
    assert.deepEqual(names.filter((n) => n.over > 6 || n.line > 0 || n.out > 0), [], slug) // the box of the letters is a little higher than they are
    await page.close()
  }
})

test('a name of several lines stays clear of what comes right under it, and the drawing keeps its width and its size', { timeout: 60000 }, async () => {
  const four = ['box rgb(200,220,250) Our side', 'actor P0 as Shop', 'actor P1 as Customer support desk', 'end', 'participant P2 as Orders', 'participant P3 as Mail']
  const written = ['title: Every order', 'actor P0 as Customer<br/>support<br/>desk', 'participant P1 as Web shop', 'participant P2@{ "type": "entity" } as Order<br/>data<br/>base']
  const said = ['P0->>P1: ask', 'P1->>P0: ok'], loop = ['loop every day', ...said, 'end']
  const cases = [
    ['loop', drawn(...four, ...loop), SCREENS.phone], ['alt', drawn(...four, 'alt in stock', ...said, 'end'), SCREENS.phone],
    ['note', drawn(...four, 'Note over P0,P2: one basket at a time', ...said), SCREENS.phone], ['written', drawn(...written, ...loop), SCREENS.phone], ['written-pc', drawn(...written, ...loop), SCREENS.pc],
    ['alone', drawn('actor A as Shop<br/>customer<br/>desk', 'loop every day', 'A->>A: look at the list', 'end'), SCREENS.pc], // narrower than 300
    ['leaves', drawn('participant P0 as Shop', 'participant P1 as Orders', ...said, 'create actor P2 as Mail<br/>and<br/>parcels', 'P1->>P2: go', 'destroy P2', 'P2->>P1: bye', ...loop), SCREENS.pc],
  ]
  for (const [name, source, screen] of cases) {
    const page = await open(`under-${name}`, source, screen)
    const got = await page.evaluate(() => {
      const svg = document.querySelector('div.mermaid svg'), at = (el) => el.getBoundingClientRect(), all = (q) => [...svg.querySelectorAll(q)], view = svg.viewBox.baseVal
      const things = all(':is(.fragments, .notes, .messages) :is(line, rect, polygon, text)').map((el) => [el.textContent || el.getAttribute('class'), at(el)])
      const meets = all('text.actor').flatMap((who) => things.filter(([, t]) => ((a) => t.left < a.right - 1 && t.right > a.left + 1 && t.top < a.bottom - 2 && t.bottom > a.top + 2)(at(who))).map(([words]) => `${who.textContent} on ${words}`))
      return {
        meets, squeezed: Math.abs(at(svg).height / view.height - at(svg).width / view.width) > 0.01,
        out: all('.actor-top, .actor-bottom, .boxes *, .sequenceTitle').filter((el) => at(el).top < at(svg).top - 1 || at(el).bottom > at(svg).bottom + 1).length,
        back: all('.actor-line').filter((l) => l.y1.baseVal.value > l.y2.baseVal.value).length,
      }
    })
    const { shows, problems } = await talk(page)
    // Someone who comes and goes in the middle has no row to move up: the name stays where Mermaid puts it.
    assert.deepEqual({ shows, problems: name === 'leaves' ? [] : problems, ...got }, { shows: 100, problems: [], meets: [], squeezed: false, out: 0, back: 0 }, name)
    await page.close()
  }
})

test('on a phone who stands outside of a box of participants does not touch it', { timeout: 60000 }, async () => {
  const page = await open('outside', drawn('participant P0 as Customer', 'box rgb(200,220,250) Our side', 'participant P1 as Order service', 'participant P2 as Database', 'end', 'participant P3 as Mail', ...asked), SCREENS.phone)
  assert.equal((await talk(page)).shows, 100)
  const [left, right, ...inside] = await page.evaluate(() => {
    const at = (q) => document.querySelector(q).getBoundingClientRect(), frame = at('.boxes rect'), who = (id) => at(`.participant[data-id="${id}"] rect`)
    return [frame.left - who('P0').right, who('P3').left - frame.right, who('P1').left - frame.left, frame.right - who('P2').right]
  })
  assert.ok(left >= 2 && right >= 2, `${left} ${right}`)
  assert.ok(Math.min(...inside) >= 2, `${inside}`)
  const long = await open('outside-long', drawn('box rgb(200,220,250) Everything that we run in our own building', 'participant P0 as Shop', 'end', 'participant P1 as Orders', 'participant P2 as Mail', ...asked), SCREENS.phone)
  const past = await long.evaluate(() => {
    const [frame, title] = [...document.querySelector('.boxes .box').children].map((el) => el.getBoundingClientRect())
    return Math.max(frame.left - title.left, title.right - frame.right)
  })
  assert.ok(past < 0, `the title stays in its box: ${past}`)
  await Promise.all([page.close(), long.close()])
})

test('on a phone a name in Japanese breaks between its words, and leaves no letter alone', { timeout: 60000 }, async () => {
  const names = ['利用者', 'フロントエンド', '注文サービス', 'データベース', '配達センター']
  const source = drawn(...names.map((n, i) => `participant P${i} as ${n}`), 'P0->>P1: 注文する', 'P1->>P2: 保存する')
  const [pc, page] = [await open('ja-names', source), await open('ja-names', '', SCREENS.phone)]
  const got = await page.evaluate(() => [...document.querySelectorAll('.actor-top text')].map((t) => [...t.querySelectorAll('tspan[x]')].map((l) => l.textContent)))
  assert.deepEqual(got.map((lines) => lines.join('')).slice(1), names.slice(1))
  assert.deepEqual(got[2], ['注文', 'サービス'])
  assert.deepEqual(got.filter((lines) => lines.some((l) => [...l].length === 1 || l.startsWith('ー'))), [])
  assert.deepEqual([(await talk(page)).shows, (await talk(page)).names], [100, (await talk(pc)).names])
  await Promise.all([pc.close(), page.close()])
})

test('who says what to whom fits again when the window changes, with its marks', { timeout: 60000 }, async () => {
  const { store } = talkboard, key = '~reserve a book for the weekend'
  store.show('talk-turns', { source: TALK, title: 'Talk' })
  store.comment('talk-turns', [{ key, label: 'reserve a book for the weekend', text: 'Which weekend?', version: 1 }])
  const page = await browser.newPage(SCREENS.pc)
  await page.goto(`${base}/talk-turns`)
  const frame = page.frameLocator('iframe')
  await frame.locator('html[data-ready]').waitFor({ state: 'attached' })
  const width = () => page.frames()[1].evaluate(() => document.querySelector('div.mermaid svg')?.viewBox.baseVal.width)
  const wide = await width()
  for (const [screen, narrow] of [[SCREENS.phone, true], [SCREENS.pc, false]]) {
    await page.setViewportSize(screen.viewport)
    await page.waitForTimeout(100)
    for (let i = 0; i < 50 && (await width()) < wide !== narrow; i++) await page.waitForTimeout(100)
    assert.deepEqual([(await width()) < wide, (await talk(page.frames()[1])).shows], [narrow, 100])
    await frame.locator('.tb-pin').waitFor()
    const [pin, words] = await page.frames()[1].evaluate((k) => [document.querySelector('.tb-pin'), document.querySelector(`[data-tb="${k}"]`)].map((el) => el.getBoundingClientRect().toJSON()), key)
    assert.ok(Math.abs(pin.top + pin.height / 2 - words.top) < 20, `${pin.top} ${words.top}`)
  }
  await page.close()
})
