// The words of <tb-note> in a chart: they have to be readable, whatever stands around the thing they are about.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright-core'
import { findBrowser, SCREENS } from '../src/look.js'
import { createTalkboard } from '../src/server.js'

let dir, talkboard, base, browser
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'talkboard-notes-'))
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

async function open(slug, source, screen) {
  talkboard.store.show(slug, { source, title: slug })
  const page = await browser.newPage(screen)
  await page.goto(`${base}/frame/${slug}/${talkboard.store.get(slug).versions.length}`)
  await page.waitForSelector('html[data-ready]', { state: 'attached' })
  return page
}
const problems = (page) => page.evaluate(() => globalThis.talkboardCheck().problems.map((p) => p.message))

/** What the words, the ring and the line of each note lie on, as "chart: words on Jan". */
const covered = (page) => page.evaluate(() => [...document.querySelectorAll('tb-chart')].flatMap((chart) => {
  const rect = (el) => el.getBoundingClientRect(), cross = (a, b, by = 1) => a.left < b.right - by && b.left < a.right - by && a.top < b.bottom - by && b.top < a.bottom - by
  const marks = [...chart.querySelectorAll('[data-mark]')], notes = marks.filter((m) => m.dataset.mark.startsWith('note: '))
  const bars = marks.filter((m) => !notes.includes(m)).map((m) => [m.dataset.mark, rect(m.querySelector('path, rect'))])
  return notes.flatMap((note) => {
    const about = note.dataset.mark.slice(6), words = [...note.querySelectorAll('text')], others = [...chart.querySelectorAll('.tb-plot text')].filter((t) => !words.includes(t)).map((t) => [t.textContent, rect(t)])
    const on = (what, r, list, by) => list.filter(([, b]) => cross(r, b, by)).map(([name]) => `${chart.id}: ${what} of ${about} on ${name}`)
    // The box of a text is higher than its digits.
    return [...words.flatMap((t) => on('words', rect(t), [...bars, ...others])), ...[...note.querySelectorAll('.ring')].flatMap((c) => on('ring', rect(c), others, 4)), ...on('line', (({ left, right, top, bottom }) => ({ left: left - 1, right: right + 1, top, bottom }))(rect(note.querySelector('.pointer'))), [...bars.filter(([name]) => name !== about), ...others], 1.5)]
  })
}))

/** What the room for notes did to the bars that stand, against the same charts without notes. */
const spoiled = async (noted, bare) => {
  const [now, before] = await Promise.all([noted, bare].map((page) => page.evaluate(() => [...document.querySelectorAll('tb-chart:is([type="columns"], [type="waterfall"], [type="histogram"])')].map((chart) => {
    const all = [...chart.querySelectorAll('[data-mark]:not([data-mark^="note: "])')].map((m) => m.querySelector('path, rect').getBoundingClientRect())
    const base = [...chart.querySelectorAll('.base')].at(-1).getBoundingClientRect().top, { top, bottom } = chart.querySelector('.tb-plot svg').getBoundingClientRect()
    return { id: chart.id, long: Math.max(...all.map((b) => b.height)), below: all.filter((b) => b.bottom > base + 3).length, out: all.filter((b) => b.top < top - 1 || b.bottom > bottom + 1).length }
  }))))
  return now.flatMap(({ id, long, below, out }, i) => [
    long < before[i].long * 0.49 && `${id}: the longest bar went from ${Math.round(before[i].long)}px to ${Math.round(long)}px`,
    below !== before[i].below && `${id}: ${below} bars under the base line, not ${before[i].below}`,
    out > before[i].out && `${id}: ${out} bars leave the drawing`,
  ].filter(Boolean))
}

const chart = (id, type, rows, notes, more = '') => `<tb-chart id="${id}" type="${type}" title="${id}"${more}>\n${rows}\n${Object.entries(notes).map(([at, words]) => `<tb-note at="${at}">${words}</tb-note>`).join('\n')}</tb-chart>`
const YEAR = 'month,Loans\nJan,2100\nFeb,2050\nMar,2400\nApr,2500\nMay,2450\nJun,2300\nJul,1700\nAug,1250\nSep,2200\nOct,2600\nNov,2700\nDec,3300'
const SHELVES = 'shelf,Books\nNorth,650\nWest,600\nSouth,300\nEast,120'

test('the words of a note stay off the bars and the numbers of a chart', { timeout: 60000 }, async () => {
  const source = [
    chart('year', 'columns', YEAR, { Aug: 'closed for 9 days', Dec: '600 of these to one school' }, ' focus="Jul"'),
    chart('profit', 'columns', 'month,Profit\nJan,20\nFeb,-30\nMar,25', { Feb: 'roof repaired' }),
    chart('shelves', 'bars', SHELVES, { West: 'moved in May', South: 'half were out on loan' }),
    chart('groups', 'bars', 'shelf,May,June\nNorth,650,500\nWest,600,620\nSouth,300,280', { 'West, June': 'moved' }),
    chart('steps', 'waterfall', 'step,change\nStart,100\nNew,60\nLost,-40\nBack,20\nEnd,=', { Lost: 'closed for 9 days' }),
    chart('kinds', 'stack', 'shelf,Novels,Comics,Maps\nNorth,14,8,3\nWest,12,9,6\nSouth,7,5,2', { 'West, Comics': 'a gift' }),
    chart('answers', 'diverge', 'question,No,Neither,Yes\nLonger hours,15,20,65\nMore seats,30,10,60\nQuiet room,50,10,40', { 'More seats, Yes': 'mostly students' }),
  ].join('')
  for (const [name, screen] of Object.entries(SCREENS)) {
    const page = await open('notes', source, screen)
    assert.deepEqual([name, ...await covered(page)], [name])
    assert.deepEqual(await problems(page), [])
    await page.close()
  }
})

test('a note without a free place is reported, and what the report says helps', { timeout: 60000 }, async () => {
  const words = 'a long remark that needs several lines before all of it has been said to the reader here and there'
  const said = async (words, height) => {
    const page = await open('low', chart('low', 'bars', 'shelf,Books\nNorth,650\nWest,640\nSouth,630\nEast,620', { South: words }, ` height="${height}"`), SCREENS.pc)
    const out = [await problems(page), await covered(page)]
    await page.close()
    return out
  }
  const [told] = await said(words, 120)
  assert.deepEqual(told, ['Chart "low": the words of <tb-note at="South"> lie on something else, as there is no free place for them. Shorten them, or give the chart more height'])
  assert.deepEqual([await said('on loan', 160), await said(words, 260)], [[[], []], [[], []]])
})

test('room for a note never squashes the bars that stand, or turns them over: the check speaks instead', { timeout: 60000 }, async () => {
  const words = 'half of them were out on loan to the school in the north for two weeks', steps = 'step,change\nStart,100\nNew,60\nLost,-40\nBack,20\nEnd,='
  const minutes = `minutes\n${Array.from({ length: 60 }, (_, i) => 1 + ((i * 7) % 11) + ((i * 5) % 13)).join('\n')}`
  const low = (on) => [['columns', YEAR, 'Mar', 120], ['waterfall', steps, 'Lost', 130], ['columns', YEAR, 'Mar', 100], ['waterfall', steps, 'Lost', 100], ['histogram', minutes, '10–12', 120]]
    .map(([type, rows, at, height], i) => chart(`low${i}`, type, rows, on ? { [at]: words } : {}, ` height="${height}"`)).join('')
  const slide = (on) => `<tb-slide><h2>Loans</h2>${['Mar', 'Dec', 'Jun'].map((at, i) => chart(`slide${i}`, 'columns', YEAR, on ? { [at]: 'closed for 9 days' } : {})).join('')}</tb-slide>`
  for (const [name, screen] of Object.entries(SCREENS)) for (const source of [low, slide]) {
    const [noted, bare] = [await open('noted', source(true), screen), await open('plain', source(false), screen)]
    assert.deepEqual([name, ...await spoiled(noted, bare)], [name])
    const told = (await problems(noted)).join('\n')
    assert.deepEqual((await covered(noted)).filter((c) => !told.includes(`Chart "${c.split(':')[0]}": the words of <tb-note`)), [])
    await Promise.all([noted.close(), bare.close()])
  }
})

test('104 made-up charts at four widths: no note lies on a bar or a number without a word from the check, and the bars keep their length', { timeout: 180000 }, async () => {
  let seed = 7
  const next = (n) => (seed = (seed * 48271) % 2147483647) % n // the same charts every time
  const between = (a, b) => a + next(b - a + 1), some = (n, f) => Array.from({ length: n }, (_, i) => f(i))
  const table = (head, n, row) => [head, ...some(n, (i) => `${['North', 'West', 'South', 'East', 'Old town', 'Harbour', 'Mill', 'Hill'][i]},${row(i)}`)].join('\n')
  const kinds = [
    () => ['bars', table('shelf,Books', between(2, 8), () => between(20, 900))],
    () => ['bars', table('shelf,May,June', between(2, 5), () => some(2, () => between(20, 900)))],
    () => ['columns', table('shelf,Books', between(2, 8), () => between(-200, 900))],
    () => ['columns', table('shelf,May,June', between(2, 6), () => some(2, () => between(20, 900)))],
    () => ['stack', table('shelf,Novels,Comics,Maps', between(2, 6), () => some(3, () => between(2, 40)))],
    () => ['diverge', table('question,No,Neither,Yes', between(2, 5), () => { const no = between(5, 60), neither = between(5, 30); return [no, neither, 100 - no - neither] })],
    () => ['waterfall', table('step,change', between(3, 8), (i) => (i ? between(-60, 90) : 200))],
    () => ['histogram', `minutes\n${some(between(20, 90), () => between(1, 30) + between(1, 30)).join('\n')}`],
    () => ['error', table('shelf,mean,low,high', between(2, 6), () => { const mean = between(20, 90); return [mean, mean - between(2, 15), mean + between(2, 15)] })],
  ]
  const words = ['moved', 'closed for 9 days', '600 of these to one school', 'half of them were out on loan to the school in the north']
  const charts = some(104, (i) => [`c${i}`, ...kinds[i % kinds.length](), next(4) ? '' : ` height="${between(100, 320)}"`])
  const plain = charts.map(([id, type, rows, more]) => chart(id, type, rows, {}, more)).join(''), bare = await open('bare', plain, SCREENS.pc)
  const names = await bare.evaluate(() => [...document.querySelectorAll('tb-chart')].map((c) => [...c.querySelectorAll('[data-mark]')].map((m) => m.dataset.mark)))
  await bare.close()
  assert.ok(names.every((n) => n.length), 'every chart was drawn')
  const source = charts.map(([id, type, rows, more], i) => chart(id, type, rows, Object.fromEntries(some(between(1, 2), () => [names[i][next(names[i].length)], words[next(words.length)]])), more)).join('')
  const silent = [], squashed = []
  for (const width of [390, 620, 900, 1280]) {
    const page = await open('many', source, { viewport: { width, height: 900 } })
    const told = (await problems(page)).flatMap((m) => { const [, id, at] = /^Chart "(.+?)": the words of <tb-note at="(.+?)">/.exec(m) ?? []; return id ? [`${id}: words of ${at} on `, `${id}: line of ${at} on `, `${id}: ring of ${at} on `] : [] })
    silent.push(...(await covered(page)).filter((c) => !told.some((t) => c.startsWith(t))).map((c) => `${width} ${c}`))
    const same = await open('bare', plain, { viewport: { width, height: 900 } })
    squashed.push(...(await spoiled(page, same)).map((c) => `${width} ${c}`))
    await Promise.all([page.close(), same.close()])
  }
  assert.deepEqual([silent, squashed], [[], []])
})

test('a note that was readable stays where it was, and leaves the rest of the chart alone', { timeout: 60000 }, async () => {
  const draw = (notes) => open('same', chart('two', 'columns', 'month,North,South\nJan,600,400\nFeb,300,200\nMar,650,100', notes), SCREENS.pc)
  const rest = (page) => page.evaluate(() => { const svg = document.querySelector('.tb-plot svg').cloneNode(true); svg.querySelector('[data-mark^="note"]')?.remove(); return svg.outerHTML })
  const bare = await draw({}), page = await draw({ 'Mar, North': 'one big order' })
  const [ring, bar, words] = await page.evaluate(() => ['.ring', '[data-mark="Mar, North"] path', '[data-mark^="note"] text'].map((q) => document.querySelector(q).getBoundingClientRect().toJSON()))
  assert.ok(Math.abs(ring.top + ring.height / 2 - bar.top) < 1 && words.bottom < ring.top, 'the ring is on the end of the bar, and the words over it')
  assert.equal(await rest(page), await rest(bare))
  await Promise.all([bare.close(), page.close()])
})
