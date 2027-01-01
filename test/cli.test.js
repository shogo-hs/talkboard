// The agent's side, as the agent runs it.
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createTalkboard, elsewhere } from '../src/server.js'

const BIN = fileURLToPath(new URL('../bin/talkboard.js', import.meta.url))
let dir, talkboard, env
const run = (...args) => new Promise((done) => execFile(process.execPath, [BIN, ...args], { env, cwd: dir }, (e, out, err) => done({ code: e?.code ?? 0, out, err })))

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'talkboard-cli-'))
  talkboard = createTalkboard({ dir })
  await new Promise((r) => talkboard.server.listen(0, '127.0.0.1', r))
  env = { ...process.env, TALKBOARD_HOME: dir, TALKBOARD_URL: `http://127.0.0.1:${talkboard.server.address().port}` }
})
after(() => (talkboard.server.close(), talkboard.server.closeAllConnections(), rmSync(dir, { recursive: true, force: true })))

test('show, wait, reply, comments', { timeout: 60000 }, async () => {
  writeFileSync(join(dir, 'shop.html'), '<h1>Shop &amp; stock</h1><div class="box" id="api">API</div>')
  const shown = await run('show', 'shop.html', '--note', 'first', '--no-look')
  assert.match(shown.out, /published shop v1: http:\/\/127\.0\.0\.1:\d+\/shop/)
  assert.equal(talkboard.store.get('shop').title, 'Shop & stock')

  assert.equal((await run('wait', 'shop', '--timeout', '1')).code, 2)
  const waiting = run('wait', 'shop')
  talkboard.store.comment('shop', [{ key: '#api', label: 'API', text: 'Why\ntwo?', version: 1 }])
  const { code, out } = await waiting
  assert.equal(code, 0)
  assert.match(out, /shop\/1 on "API" \[#api\]\n {2}person: Why\n {4}two\?/)

  assert.match((await run('reply', 'shop/1', 'There', 'is', 'one.', '--done')).out, /marked it done/)
  assert.equal(talkboard.store.get('shop').threads[0].messages[1].text, 'There is one.')
  assert.equal((await run('comments', 'shop')).out.trim(), 'No open threads.')
  assert.match((await run('comments', 'shop', '--all')).out, /agent: There is one\./)
  assert.equal((await run('source', 'shop')).out, '<h1>Shop &amp; stock</h1><div class="box" id="api">API</div>')
})

test('a comment answered after `comments` does not come again, but words written after that do', async () => {
  talkboard.store.show('twice', { source: '<p id="x">x</p>', title: 'Twice' })
  talkboard.store.comment('twice', [{ key: '#x', label: 'x', text: 'Why?' }])
  assert.match((await run('comments', 'twice')).out, /person: Why\?/)
  assert.equal(talkboard.store.unread(['twice']).length, 1, 'looking takes it from no other agent')
  await run('reply', 'twice/1', 'Because.')
  assert.equal((await run('wait', 'twice', '--timeout', '1')).code, 2)

  await run('comments', 'twice')
  talkboard.store.comment('twice', [{ thread: 1, text: 'One more thing' }])
  await run('reply', 'twice/1', 'An answer to the first')
  assert.match((await run('wait', 'twice', '--timeout', '1')).out, /One more thing/, 'an answer does not swallow what the agent has not seen')
})

test('show names the open comments whose mark is gone, once, and says what helps', { timeout: 120000 }, async () => {
  const draw = async (body) => (writeFileSync(join(dir, 'marks.html'), `<h1>Library</h1>${body}`), (await run('show', 'marks.html')).out)
  const lost = (out) => out.split('\n').filter((line) => line.includes('has lost its mark')).map((line) => line.match(/marks\/\d+/)[0])
  const desk = '<div class="box" id="desk">Front desk</div>', list = '<table><tr><td>Kept for 7 days</td></tr><tr><td>Open on Sunday</td></tr></table>'
  const chart = (rows) => `<tb-chart id="loans" type="bars" title="Loans">day,loans\n${rows}</tb-chart>`
  await draw(`<div class="row">${desk}<div class="box" id="shelf">Shelf</div></div><tb-link from="desk" to="shelf"></tb-link>${list}${chart('Mon,3\nTue,5')}`)
  talkboard.store.comment('marks', [
    { key: '#desk', label: 'Front desk', text: 'Who is there?' }, { key: '~Kept for 7 days', label: 'Kept for 7 days', text: 'Why 7?' }, { key: '#desk>shelf', label: 'desk>shelf', text: 'Who carries it?' },
    { key: '#loans/Tue', label: 'Tue 5', text: 'Why so many?' }, { key: '~Open on Sunday', label: 'Open on Sunday', text: 'Until when?' }, { key: null, label: '', text: 'Nice' },
  ])
  assert.deepEqual(lost(await draw(`<div class="row">${desk}<div class="box" id="shelf">Shelf, by the door</div></div><tb-link from="desk" to="shelf"></tb-link>${list}${chart('Mon,3\nTue,6')}`)), [], 'nothing is said while every mark is there')

  const redrawn = `<div class="row"><div class="box" id="counter">Counter, two people</div><div class="box" id="shelf">Shelf</div></div>${list.replace('7 days', '10 days')}${chart('Mon,3')}`
  const out = await draw(redrawn)
  assert.deepEqual(lost(out), ['marks/1', 'marks/2', 'marks/3', 'marks/4'])
  assert.match(out, /published marks v3/)
  assert.match(out, /marks\/1 on "Front desk" has lost its mark in this version\. If something here stands for that now, give it id="desk" and show again/)
  assert.match(out, /marks\/2 on "Kept for 7 days" has lost its mark in this version\. Say in the thread where to look instead/)

  const mended = await draw(redrawn.replace('counter', 'desk'))
  assert.deepEqual(lost(mended), [], 'what is gone for good is not repeated with every version')
  await run('reply', 'marks/5', 'Until noon.', '--done')
  assert.deepEqual(lost(await draw('<div class="box" id="shelf">Shelf</div>')), ['marks/1'], 'the id was given back, and a settled comment needs no mark')
})

test('a lost mark that an id brings back is told so, for arrows, charts and Mermaid too, and not after an answer', { timeout: 120000 }, async () => {
  const draw = async (body, ...flags) => (writeFileSync(join(dir, 'renamed.html'), `<h1>Library</h1>${body}`), (await run('show', 'renamed.html', ...flags)).out.split('\n').filter((line) => line.includes('has lost its mark')))
  const body = ({ desk = 'desk', shelf = 'shelf', loans = 'loans', day = 'Tue', clerk = 'clerk', order = 'order', group = 'Back room' } = {}) => `<div class="row"><div class="box" id="${desk}">Desk</div><div class="box" id="${shelf}">Shelf</div><div class="box" id="door">Door</div></div><div id="${clerk}" pic="person key">Clerk</div>
    <tb-link from="${desk}" to="${shelf}"></tb-link><tb-link from="${shelf}" to="door"></tb-link><tb-chart id="${loans}" type="bars" title="Loans">day,loans\nMon,3\n${day},5</tb-chart>
    <pre class="mermaid">flowchart TD\n${order}[Order]--&gt;pack[Pack]\nsubgraph ${group}\npack\nend</pre>`
  await draw(body())
  talkboard.store.comment('renamed', ['#desk>shelf', '#shelf>door', '#loans/Tue', '#clerk.key', '#order', '#subGraph0'].map((key) => ({ key, label: key.slice(1), text: 'Why?' })))
  const renamed = body({ desk: 'counter', shelf: 'rack', loans: 'lent', clerk: 'guide', order: 'request', group: 'kitchen[Kitchen]' })
  const lost = await draw(renamed)
  const advice = lost.map((line) => line.match(/give (.+) and show again/)?.[1])
  assert.deepEqual(advice, ['the box it starts at id="desk" and the box it ends at id="shelf"', 'the box it starts at id="shelf"', 'what it is a part of id="loans"', 'what it is a part of id="clerk"', 'it id="order"', undefined], 'a name Mermaid made up cannot be given back')

  await run('reply', 'renamed/1', 'Now between the counter and the rack.')
  assert.deepEqual((await draw(renamed, '--title', 'Books')).map((line) => line.match(/renamed\/\d/)[0]), ['renamed/2', 'renamed/3', 'renamed/4', 'renamed/5', 'renamed/6'], 'the same drawing again: what was answered is not asked for twice')
  assert.deepEqual(await draw(body()), [], 'the names it was told bring the marks back')
  assert.match((await draw(body({ day: 'Wed' })))[0], /renamed\/3 .* in this version\. Say in the thread/, 'the chart kept its id: the bar is what went')
})

test('a board drawn over that of another project is told so, with what to do, and the same board drawn again is not', { timeout: 60000 }, async () => {
  const shop = (more = '') => `<title>How an order is paid</title><h1>How an order is paid</h1><p>The cart asks the payment service, which holds the money until the stock room has packed every parcel.${more}</p>`
  const library = '<title>Who brings a book back</title><h1>Who brings a book back</h1><p>A reader drops novels at the front desk; later somebody sorts them onto shelves, or repairs torn pages.</p>'
  const draw = async (source, file = 'architecture.html') => {
    writeFileSync(join(dir, file), source)
    const { code, out } = await run('show', file, '--board', 'architecture', '--no-look')
    assert.equal(code, 0)
    return out.split('\n').filter((line) => line.startsWith('note:')).map((line) => line.match(/"How an order is paid" \(v\d\)|talkboard source .*$/g))
  }
  assert.deepEqual(await draw(shop()), [], 'a first version')
  assert.deepEqual(await draw(shop(' Refunds take three days.')), [], 'a redraw')
  const [note] = await draw(library)
  assert.deepEqual(note, ['"How an order is paid" (v2)', 'talkboard source architecture 2 > architecture-v2.html, then talkboard show architecture-v2.html --board architecture'])

  const { out } = await run('source', 'architecture', '2')
  assert.deepEqual(await draw(out, 'architecture-v2.html'), [], 'putting the other board back')
  assert.equal(talkboard.store.source('architecture', 4), shop(' Refunds take three days.'))
  assert.equal(talkboard.store.get('architecture').title, 'How an order is paid')
})

test('a board of other work that is drawn over is named as the list named it, also when this work had the name before', { timeout: 60000 }, async () => {
  const shop = (more = '') => `<h1>How an order is paid</h1><p>The cart asks the payment service, which holds the money until the stock room has packed every parcel.${more}</p>`
  const library = (more = '') => `\uFEFF<h1>Who brings a book back</h1><p>A reader drops novels at the front desk; later somebody sorts them onto shelves, or repairs torn pages.${more}</p>`
  const draw = async (source, ...flags) => {
    writeFileSync(join(dir, 'overview.html'), source)
    return (await run('show', 'overview.html', '--no-look', ...flags)).out.match(/(?<=^note: .* showed ).*?(?=, which)/m)?.[0]
  }
  await draw(shop(), '--title', 'Payments')
  assert.equal(await draw(library()), '"How an order is paid" (v1, "Payments" in the list)', 'a name given with --title')
  assert.equal(await draw(library()), '"How an order is paid" (v1)', 'the same file once more: the list has another name by now')
  assert.equal(await draw(shop(' Refunds take three days.')), '"Who brings a book back" (v2)', 'the first work draws on, over the other')
  assert.equal(await draw(shop(' Refunds take a week.')), undefined, 'and once it was told, no more')
  assert.equal(await draw(library()), undefined, 'the very drawing that was here before is put back, from a file with the mark that Windows puts before UTF-8')
  await run('rename', 'overview', 'Lending desk')
  assert.equal(await draw(shop(' Refunds take a month.')), '"Who brings a book back" (v5, "Lending desk" in the list)', 'a name the person gave')
  assert.equal(await draw(library(' A late one costs a coin.')), '"How an order is paid" (v6, "Lending desk" in the list)', 'that name stays, over a drawing it was not given to')
})

test('a board drawn again in another language still says which comments lost their mark', { timeout: 120000 }, async () => {
  const draw = async (source) => (writeFileSync(join(dir, 'giveback.html'), source), (await run('show', 'giveback.html')).out.match(/may have replaced another board|giveback\/\d+ on ".*?" has lost its mark/g))
  await draw('<h1>Who brings a book back</h1><div class="box" id="desk">Front desk</div><p>A reader drops novels here; later somebody sorts them onto shelves, or repairs torn pages.</p>')
  talkboard.store.comment('giveback', [{ key: '#desk', label: 'Front desk', text: 'Who is there?' }])
  assert.deepEqual(await draw('<h1>本の返却</h1><div class="box" id="counter">窓口</div><p>読者がここへ小説を返したら、司書は破れたページを直し、夕方までに棚へ戻しておく。</p>'), ['may have replaced another board', 'giveback/1 on "Front desk" has lost its mark'])
})

test('a file in UTF-16, as > in Windows PowerShell writes it, is not published as broken letters', { timeout: 60000 }, async () => {
  writeFileSync(join(dir, 'utf16.html'), '\uFEFF<h1>Front desk</h1>', 'utf16le')
  const { code, out, err } = await run('show', 'utf16.html', '--no-look')
  assert.deepEqual([code, out, talkboard.store.has('utf16')], [1, '', false])
  assert.match(err, /utf16\.html is not UTF-8\. .*Command Prompt/)
  writeFileSync(join(dir, 'utf16.html'), '\uFEFF<h1>Front desk</h1>')
  assert.equal((await run('show', 'utf16.html', '--no-look')).code, 0, 'the mark that Windows puts before UTF-8 does no harm')
})

test('two boards are told apart in a language without spaces, and not when there are too few words to tell', { timeout: 60000 }, async () => {
  const notes = async (board, source) => (writeFileSync(join(dir, 'x.html'), source), (await run('show', 'x.html', '--board', board, '--no-look')).out.match(/^note:/gm)?.length ?? 0)
  const order = '<h1>注文の流れ</h1><p>客が商品をカートに入れると、決済の画面が開き、倉庫の係が箱に詰めて配達員に渡す。</p>'
  const drawn = []
  for (const source of [order, order.replace('配達員に渡す', '翌朝トラックに積む'), '<h1>本の返却</h1><p>読者が窓口へ小説を返したら、司書は破れたページを直し、夕方までに棚へ戻しておく。</p>']) drawn.push(await notes('flow', source))
  assert.deepEqual(drawn, [0, 0, 1])
  assert.deepEqual([await notes('tiny', '<h1>Cart</h1>'), await notes('tiny', '<h1>Shelf</h1>')], [0, 0])
})

test('pics lists the words, and finds some by meaning', async () => {
  assert.match((await run('pics')).out, /^who: robot .*\n[^]*^tools: .*wrench/m)
  assert.match((await run('pics', 'mail', 'zzz')).out, /^mail: letter\b.*\nzzz: nothing/)
})

test('a deleted board leaves the list, ends the wait, and can be brought back', async () => {
  for (const slug of ['old', 'other']) talkboard.store.show(slug, { source: `<p>${slug}</p>`, title: slug })
  talkboard.store.comment('old', [{ text: 'Keep this' }])
  await run('comments', 'old'), await run('reply', 'old/1', 'Yes')
  const waiting = run('wait', 'old'), elsewhere = run('wait', 'other')
  await new Promise((r) => setTimeout(r, 700))
  const { out } = await run('delete', 'old')
  assert.match((await waiting).err, /"old" was deleted/)
  assert.doesNotMatch((await run('list')).out, /^old /m)
  assert.equal((await run('delete', 'old')).code, 1)
  await fetch(`${env.TALKBOARD_URL}/api/boards/other/comments`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ comments: [{ text: 'Still here' }] }) })
  assert.match((await elsewhere).out, /Still here/, 'an agent waiting on another board notices nothing')

  assert.match(out, /old is in the trash until .+talkboard restore old\n/)
  assert.match((await run('trash')).out, /^old {2}until .+ old\n {2}old-\d{17}$/m)
  talkboard.store.show('old', { source: '<p>new</p>', title: 'New' })
  assert.match((await run('restore', 'old')).out, /restored as old-2: http/)
  assert.equal(talkboard.store.get('old').title, 'New')
  assert.equal(talkboard.store.get('old-2').deleted, undefined)
  assert.equal(talkboard.store.get('old-2').threads[0].messages[0].text, 'Keep this')
})

test('a name somebody chose stays when the board is drawn again', async () => {
  writeFileSync(join(dir, 'plan.html'), '<h1>Plan</h1>')
  await run('show', 'plan.html', '--no-look')
  assert.match((await run('rename', 'plan', 'Autumn', 'menu')).out, /plan is now called "Autumn menu"/)
  writeFileSync(join(dir, 'plan.html'), '<h1>Plan B</h1>')
  await run('show', 'plan.html', '--no-look', '--title', 'Plan C')
  const { title, versions } = talkboard.store.get('plan')
  assert.deepEqual([title, versions.length], ['Autumn menu', 2])
  assert.match((await run('list')).out, /^plan {2}v2 .* Autumn menu$/m)
  assert.equal((await run('rename', 'plan', ' ')).code, 1)
  assert.equal(talkboard.store.get('plan').title, 'Autumn menu')
})

test('a favorite cannot be deleted until the star is off', async () => {
  talkboard.store.show('loved', { source: '<p>1</p>', title: 'Loved' })
  const star = (favorite) => fetch(`${env.TALKBOARD_URL}/api/boards/loved/favorite`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ favorite }) })
  assert.equal((await star('no')).status, 400)
  assert.equal((await star(true)).status, 200)
  talkboard.store.show('loved', { source: '<p>2</p>' }), talkboard.store.rename('loved', 'Still loved')
  assert.match((await run('list')).out, /^loved .* ★ Still loved$/m)
  const { code, err } = await run('delete', 'loved')
  assert.equal(code, 1)
  assert.match(err, /"loved" is a favorite/)
  assert.ok(talkboard.store.has('loved'))
  await star(false)
  assert.equal((await run('delete', 'loved')).code, 0)
})

test('a board with a broken arrow is not published', { timeout: 60000 }, async () => {
  writeFileSync(join(dir, 'broken.html'), '<h1>x</h1><div class="box" id="a">A</div><tb-link from="a" to="nowhere"></tb-link>')
  const { code, out, err } = await run('show', 'broken.html')
  assert.equal(code, 1)
  assert.match(out, /ERROR \(pc, phone\) .*"nowhere"/)
  assert.match(err, /Not published/)
  assert.equal(talkboard.store.has('broken'), false)
})

test('the check says what came out in another arrangement than it was written for, where the board could not settle it', { timeout: 60000 }, async () => {
  const people = (...names) => names.map((n) => `<div id="${n}" pic="person"><strong>${n}</strong>waits here</div>`).join('')
  const names = ['Ana', 'Ben', 'Cleo', 'Dan', 'Eve', 'Finn', 'Gil', 'Hana', 'Ivy']
  const row = (...names) => `<div class="row">${people(...names)}</div>`
  const links = (without) => names.slice(1).map((n, i) => n === without ? '' : `<tb-link from="${names[i]}" to="${n}">a heavy parcel</tb-link>`).join('')
  const notes = (style) => `<tb-slide><div><div class="note">Open on Sunday?</div><div class="note"${style}>Who has the key?</div></div></tb-slide>`
  const look = async (name, html) => {
    writeFileSync(join(dir, `${name}.html`), html)
    return (await run('look', `${name}.html`)).out.split('\n').filter((l) => /^(fix|ERROR)/.test(l))
  }
  const [bad, good] = await Promise.all([look('bad', row(...names) + links()), look('good', row(...names.slice(0, 5)) + row(...names.slice(5)) + links('Finn'))])
  assert.equal(bad.length, 1, bad.join('\n'))
  assert.match(bad[0], /\(pc\) .*"\w+" dropped to the next line.*Make two rows/)
  assert.deepEqual(good, [])
  // On a slide more distance would push out what stands below, so that is left to the one who draws.
  const [touch, apart] = [await look('touch', notes('')), await look('apart', notes(' style="margin-top: 24px"'))]
  assert.match(touch.join('\n'), /"Open on Sunday\?" and "Who has the key\?" touch\. Put style="margin-top: 24px" on the second/)
  assert.deepEqual(apart, [])

  // Outside a row there is nothing to take the width from, and a column with room beside it was meant.
  const grid = (width) => `<div style="display: grid; grid-template-columns: ${width}px 1fr; gap: 20px"><div class="cast">${people('Ivy', 'Jon', 'Kim')}</div><div class="box">Counter</div></div>`
  const [narrow, wide, meant] = await Promise.all([look('narrow', grid(160)), look('widened', grid(320)), look('meant', `<div class="cast" style="grid-template-columns: 1fr">${people('Lea', 'Max')}</div>`)])
  assert.match(narrow.join('\n'), /\(pc\) The 3 things in the \.cast with "Ivy" stand in one column\. The place it is in is 160px wide: give it 320px/)
  assert.deepEqual([wide, meant].flat().filter((l) => l.includes('column')), [])
})

test('the check sees what sticks out of a phone, and names it', { timeout: 60000 }, async () => {
  writeFileSync(join(dir, 'wide.html'), '<h1>Shelves</h1><div class="box" id="shelf" style="width: 600px; max-width: none">A long shelf</div>')
  const { out } = await run('look', 'wide.html')
  assert.match(out, /fix \(phone\) The board is \d+px wide on a 390px screen.*"A long shelf" sticks out/)
})

/** Starts `serve` on a machine that has these networks, and returns what it prints. */
async function serveWith(networks, args = [], set = {}) {
  const list = Object.fromEntries(networks.map((name, i) => [name, [{ family: 'IPv4', internal: false, address: `192.0.2.${i + 1}` }]]))
  const fake = `import os from 'node:os'; import { syncBuiltinESMExports } from 'node:module'; os.networkInterfaces = () => (${JSON.stringify(list)}); syncBuiltinESMExports()`
  const server = spawn(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(fake)}`, BIN, 'serve', '--port', '0', ...args], { env: { ...env, ...set } })
  try {
    return String((await once(server.stdout, 'data'))[0])
  } finally {
    server.kill()
  }
}

test('a sandbox without the network is named, with what to do about it', async () => {
  // Refuses what such a sandbox refuses, in the words of the system.
  const refuse = `import net from 'node:net'
    const no = (what) => Object.assign(new Error(what + ' EPERM: operation not permitted 127.0.0.1'), { code: 'EPERM', syscall: what })
    net.Server.prototype.listen = function () { process.nextTick(() => this.emit('error', no('listen'))); return this }
    net.Socket.prototype.connect = function () { process.nextTick(() => this.destroy(no('connect'))); return this }`
  writeFileSync(join(dir, 'boxed.html'), '<h1>Orders</h1>')
  const open = env
  env = { ...open, NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(refuse)}` }
  try {
    for (const [what, ...args] of [['listen', 'show', 'boxed.html'], ['connect', 'show', 'boxed.html', '--no-look'], ['connect', 'wait', 'boxed'], ['listen', 'serve', '--port', '0']]) {
      const { code, err } = await run(...args)
      assert.equal(code, 1)
      assert.match(err, new RegExp(`^talkboard: .*not allowed.* sandbox .*${what} EPERM.*\\nRun the same command again outside the sandbox\\. .*permission.*\\n$`), args.join(' '))
    }
  } finally {
    env = open
  }
})

test('what was refused is said for a name with several addresses, and for a disk that is read-only', async () => {
  // Node puts the refusals of all addresses under one error without a message.
  const refuse = `import fs from 'node:fs'; import net from 'node:net'; import { syncBuiltinESMExports } from 'node:module'
    const no = (code, message, more) => Object.assign(new Error(code + ': ' + message), { code, ...more })
    net.Socket.prototype.connect = function () { process.nextTick(() => this.destroy(Object.assign(new AggregateError([no('EPERM', 'connect ::1'), no('EPERM', 'connect 127.0.0.1')]), { code: 'EPERM' }))); return this }
    fs.mkdirSync = (path) => { throw no('EROFS', 'read-only file system, mkdir', { path }) }; syncBuiltinESMExports()`
  const open = env
  env = { ...open, NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(refuse)}` }
  try {
    for (const [what, ...args] of [['EPERM: connect ::1', 'list'], ['EROFS: read-only file system, mkdir', 'serve', '--port', '0']]) {
      const { code, err } = await run(...args)
      assert.equal(code, 1)
      assert.match(err, new RegExp(`^talkboard: .* sandbox around it: ${what}\\nRun the same command again outside the sandbox\\.`), args.join(' '))
    }
  } finally {
    env = open
  }
})

test('a file or folder this user may not use is not blamed on a sandbox first', { skip: process.getuid?.() === 0 && 'root may use everything' }, async () => {
  const shut = join(dir, 'shut'), photo = join(dir, 'photo.png'), open = env
  mkdirSync(shut)
  writeFileSync(photo, 'x')
  writeFileSync(join(dir, 'photo.html'), '<h1>Orders</h1><img src="photo.png">')
  chmodSync(shut, 0o500)
  chmodSync(photo, 0)
  env = { ...open, TALKBOARD_HOME: join(shut, 'data') }
  try {
    for (const [path, ...args] of [[shut, 'serve', '--port', '0'], [photo, 'show', 'photo.html', '--no-look']]) {
      const { code, err } = await run(...args)
      assert.equal(code, 1)
      assert.match(err, /^talkboard: this command was not allowed to use a file or folder: EACCES: .*\nLook at who owns that path/, args.join(' '))
      assert.ok(err.includes(path), err)
    }
  } finally {
    env = open
    chmodSync(shut, 0o700)
  }
})

test('a browser that ends without a word is reported with how it ended, and with where else to check', { timeout: 60000 }, async () => {
  const quiet = join(dir, 'quiet'), open = env
  writeFileSync(quiet, '#!/bin/sh\nexit 3\n', { mode: 0o755 })
  writeFileSync(join(dir, 'silent.html'), '<h1>Orders</h1>')
  env = { ...open, TALKBOARD_BROWSER: quiet }
  try {
    const { code, out } = await run('show', 'silent.html')
    assert.equal(code, 0)
    assert.match(out, /^not checked: .* did not start: .*exitCode=3.* sandbox .*talkboard look outside it.*\npublished silent v1/)
  } finally {
    env = open
  }
})

test('a browser that does not start costs only the check', { timeout: 60000 }, async () => {
  writeFileSync(join(dir, 'unseen.html'), '<h1>Orders</h1>')
  const open = env
  env = { ...open, TALKBOARD_BROWSER: process.execPath } // it runs, and stops at the first flag it does not know
  try {
    const { code, out, err } = await run('show', 'unseen.html')
    assert.deepEqual({ code, err }, { code: 0, err: '' })
    assert.match(out, /^not checked: .* did not start: .*bad option.*\npublished unseen v1/)
    const looked = await run('look', 'unseen.html')
    assert.equal(looked.code, 1)
    assert.match(looked.err, /^talkboard: .* did not start: .*\n$/, 'one line, not the log of the browser')
  } finally {
    env = open
  }
})

test('serve leaves out the networks of containers and virtual machines, and keeps a real bridge', async () => {
  const real = ['eth0', 'br-lan', 'br-eth0', 'vEthernet (Office)'], inside = ['docker0', 'br-0123456789ab', 'veth12ab', 'virbr0', 'podman0', 'lxdbr0', 'cni0', 'vboxnet0', 'vmnet8', 'vEthernet (WSL (Hyper-V firewall))', 'VMware Network Adapter VMnet8']
  const out = await serveWith([...real, ...inside], ['--host', '0.0.0.0'])
  assert.deepEqual(out.match(/192\.0\.2\.\d+/g), real.map((_, i) => `192.0.2.${i + 1}`))
})

test('serve says so when the other commands will not find it', async () => {
  assert.match(await serveWith([], [], { TALKBOARD_URL: undefined }), /set TALKBOARD_URL to the first address above/)
  assert.doesNotMatch(await serveWith([]), /set TALKBOARD_URL/)
})

test('what the check tells an agent to write mends the board, and a column that was meant is left alone', { timeout: 60000 }, async () => {
  const people = (...names) => names.map((n) => `<div pic="person"><strong>${n}</strong>waits here</div>`).join('')
  const teams = `<div class="row">${['north', 'south', 'west'].map((id) => `<div class="group" id="${id}"><h3>${id}</h3><div class="cast">${people('Ana', 'Ben', 'Cleo')}</div></div>`).join('')}</div><tb-link from="north" to="south"></tb-link><tb-link from="south" to="west"></tb-link>`
  const meant = `<div class="row"><div class="cast" style="grid-template-columns: 1fr; max-width: 180px">${people('Lea', 'Max')}</div><div class="box">Counter</div></div>`
  const note = '<div class="note">Open on Sunday?</div><a href="https://example.com">Opening hours</a>'
  const words = (style) => `<p${style}>https://example.com/orders/2026/deliveries/warehouse-north/shelf-0042/parcel-000123456789</p>`
  const code = (style) => `<pre${style}>send_parcel(order, to='north', by='van', on='Monday', note='ring twice')</pre>`
  const look = async (name, html) => {
    writeFileSync(join(dir, `${name}.html`), `<h1>Parcels</h1>${html}`)
    return (await run('look', `${name}.html`)).out.split('\n').filter((l) => /^(fix|ERROR)/.test(l))
  }
  const asTold = (found, about) => ` ${found.find((l) => about.test(l))?.match(/style="[^"]+"/)?.[0]}`

  const found = await look('told', meant + teams + note + words(''))
  assert.deepEqual(found.filter((l) => /Lea|column|touch/.test(l)), [])
  assert.match(found.join('\n'), /The words "https:.+" stick out/)
  assert.deepEqual(await look('mended', meant + teams + note + words(asTold(found, /stick out/))), [])
  assert.deepEqual(await look('code', code(asTold(await look('code', code('')), /The words "send_parcel.+" stick out/))), [])
})

const onNetwork = elsewhere({ address: () => ({ address: '0.0.0.0', port: 0 }) }).length > 0

test('serve on the network prints only addresses that open on another device', { skip: !onNetwork && 'this machine is on no network' }, async () => {
  const serve = async (host) => {
    const server = spawn(process.execPath, [BIN, 'serve', '--host', host, '--port', '0'], { env })
    try {
      const [out] = await once(server.stdout, 'data')
      return await Promise.all(String(out).match(/http\S+/g).map(async (url) => {
        const { status, headers } = await fetch(url, { redirect: 'manual' })
        return { url, status, remembered: /^talkboard=/.test(headers.get('set-cookie') ?? '') }
      }))
    } finally {
      server.kill()
    }
  }
  const [here, ...others] = await serve('0.0.0.0')
  assert.match(here.url, /^http:\/\/127\.0\.0\.1:\d+\/$/)
  assert.ok(others.length)
  assert.deepEqual(others.filter((a) => a.url.includes('0.0.0.0') || !a.remembered), [])

  const { hostname } = new URL(others[0].url)
  assert.deepEqual((await serve(hostname)).map((a) => [new URL(a.url).hostname, a.remembered]), [[hostname, true]])
})

test('url and show give the address for another device while the server is on the network', { skip: !onNetwork && 'this machine is on no network' }, async (t) => {
  const { server } = createTalkboard({ dir })
  await new Promise((r) => server.listen(0, '0.0.0.0', r))
  const url = env.TALKBOARD_URL
  t.after(() => (env.TALKBOARD_URL = url, server.close(), server.closeAllConnections()))
  env.TALKBOARD_URL = `http://127.0.0.1:${server.address().port}`

  const [here, first] = (await run('url')).out.trim().split('\n')
  assert.equal(here, `${env.TALKBOARD_URL}/`)
  assert.match(first ?? 'no address for another device', /^http:.+\/\?key=/)
  const cookie = (await fetch(first, { redirect: 'manual' })).headers.get('set-cookie').split(';')[0]

  writeFileSync(join(dir, 'route.html'), '<h1>Route</h1>')
  const { out } = await run('show', 'route.html', '--no-look')
  const [, there] = out.match(/^published route v1: http:\/\/127\S+\/route\n {2}on another device: (\S+)/) ?? []
  assert.equal(new URL(there).host, new URL(first).host)
  assert.doesNotMatch(out, /key=/)
  assert.match(out, /Tell the person both kinds of address/)
  assert.equal((await fetch(there)).status, 401)
  assert.equal((await fetch(there, { headers: { cookie } })).status, 200)
  assert.match((await run('list')).out, /^route .*\n {2}http:\S+\/route\n {2}on another device: \S+\/route/m)
})

/** A copy of the package that can be updated, with a port of its own instead of the usual one, where the person's own server may run. */
async function installed(t) {
  const at = mkdtempSync(join(tmpdir(), 'talkboard-installed-')), pids = join(at, 'pids')
  const free = createServer().listen(0, '127.0.0.1')
  await once(free, 'listening')
  const { port } = free.address()
  await new Promise((r) => free.close(r))
  for (const part of ['bin', 'src', 'board', 'package.json']) cpSync(fileURLToPath(new URL(`../${part}`, import.meta.url)), join(at, part), { recursive: true })
  const edit = (file, from, to) => {
    const old = readFileSync(join(at, file), 'utf8'), made = old.replace(from, to)
    assert.notEqual(made, old, `${file} has ${from}`)
    writeFileSync(join(at, file), made)
  }
  edit('src/cli.js', 'const PORT = 4870', `const PORT = ${port}`)
  edit('package.json', /"version": "[^"]+"/, '"version": "7.9.0"')
  edit('bin/talkboard.js', 'process.exitCode =', `if (process.argv[2] === 'serve') (await import('node:fs')).appendFileSync(${JSON.stringify(pids)}, process.pid + ' ')\nprocess.exitCode =`)
  const servers = () => (existsSync(pids) ? readFileSync(pids, 'utf8').trim().split(' ').map(Number) : [])
  t.after(() => {
    for (const child of children) child.kill()
    for (const pid of servers()) try { process.kill(pid) } catch {}
    rmSync(at, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })
  const own = { ...env, TALKBOARD_HOME: join(at, 'home'), TALKBOARD_URL: undefined }
  const children = []
  const start = (args, set) => {
    children.push(spawn(process.execPath, [join(at, 'bin/talkboard.js'), ...args], { env: { ...own, ...set }, cwd: dir }))
    return children.at(-1)
  }
  const talk = async (args, set) => {
    const child = start(args, set)
    let out = ''
    for (const from of [child.stdout, child.stderr]) from.on('data', (d) => (out += d))
    await once(child, 'close')
    return out
  }
  const update = () => {
    edit('package.json', '7.9.0', '7.10.0')
    edit('src/store.js', 'There is no board named', 'Since the update, there is no board named')
  }
  return { url: `http://127.0.0.1:${port}`, start, talk, update, servers }
}

test('after an update, the server that a command started is replaced, and nobody who waits is lost', { timeout: 60000 }, async (t) => {
  const { url, talk, update } = await installed(t)
  writeFileSync(join(dir, 'loans.html'), '<h1>Loans</h1><div class="box" id="desk">Desk</div>')
  assert.match(await talk(['show', 'loans.html', '--no-look']), /published loans v1/)
  assert.match(await talk(['source', 'none']), /^talkboard: There is no board/)
  const waiting = talk(['wait', 'loans'])
  while (!(await (await fetch(`${url}/api/boards/loans`)).json()).watched) await new Promise((r) => setTimeout(r, 50))

  update()
  const [first, second] = await Promise.all([talk(['source', 'none']), talk(['list'])]) // two at once
  assert.match(first, /^talkboard: Since the update, there is no board/)
  assert.match(second, /^loans {2}v1 {2}0 open/)
  assert.doesNotMatch(await talk(['show', 'loans.html', '--no-look']), /note:/)

  await fetch(`${url}/api/boards/loans/comments`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ comments: [{ key: '#desk', label: 'Desk', text: 'Who sits there?', version: 1 }] }) })
  assert.match(await waiting, /person: Who sits there\?/)
})

test('the server that a command started does not stay in the folder of that command, and finds its boards there all the same', { timeout: 60000, skip: !existsSync('/proc/self/cwd') && 'only Linux shows the folder of a process as a file' }, async (t) => {
  const { talk, update, servers } = await installed(t)
  const project = mkdtempSync(join(dir, 'project-')), records = join(project, 'records')
  writeFileSync(join(dir, 'parcels.html'), '<h1>Parcels</h1>')
  const set = { TALKBOARD_HOME: join(relative(dir, project), 'records'), TALKBOARD_BROWSER: 'bin/chrome' } // relative to the folder of the command
  const runsIn = () => readlinkSync(`/proc/${servers().at(-1)}/cwd`)
  assert.match(await talk(['show', 'parcels.html', '--no-look'], set), /published parcels v1/)
  assert.equal(runsIn(), realpathSync(records))

  update()
  assert.match(await talk(['list'], set), /^parcels {2}v1/)
  assert.equal(servers().length, 2, 'it was replaced')
  assert.equal(runsIn(), realpathSync(records))
  assert.ok(readFileSync(`/proc/${servers().at(-1)}/environ`, 'utf8').split('\0').includes(`TALKBOARD_BROWSER=${join(dir, 'bin/chrome')}`), 'the next server finds the browser too')
})

test('a server started by hand is left alone after an update, and show says that it is older', { timeout: 60000 }, async (t) => {
  const { start, talk, update, servers } = await installed(t)
  const server = start(['serve', '--port', '0'])
  const TALKBOARD_URL = String((await once(server.stdout, 'data'))[0]).match(/http:\S+/)[0]
  writeFileSync(join(dir, 'returns.html'), '<h1>Returns</h1>')
  const show = () => talk(['show', 'returns.html', '--no-look'], { TALKBOARD_URL })
  assert.doesNotMatch(await show(), /note:/)
  update()
  assert.match(await show(), /published returns v1[^]*\nnote: the server at http:\S+ still runs talkboard 7\.9\.0, and this command is 7\.10\.0\. Until that server is restarted/)
  assert.equal(servers().length, 1)
  assert.equal(server.exitCode, null)
})

test('with TALKBOARD_URL, a command waits for a server that is just being replaced', { timeout: 60000 }, async (t) => {
  const { url, start, talk, servers } = await installed(t)
  const listing = talk(['list'], { TALKBOARD_URL: url })
  await new Promise((r) => setTimeout(r, 1000)) // nothing listens on the port, as between the old server and the new one
  assert.equal(servers().length, 0, 'the command starts none itself')
  start(['serve', '--port', new URL(url).port])
  assert.equal(await listing, 'No boards yet.\n')
})

test('about an older server given by TALKBOARD_URL, show does not promise that a command starts it', { timeout: 60000 }, async (t) => {
  const { url, start, talk, update } = await installed(t)
  await once(start(['serve']).stdout, 'data')
  update()
  writeFileSync(join(dir, 'shelves.html'), '<h1>Shelves</h1>')
  const note = async (set) => (await talk(['show', 'shelves.html', '--no-look'], set)).match(/^note: .*/m)?.[0]
  assert.match(await note(), /the next talkboard command starts it$/)
  assert.match(await note({ TALKBOARD_URL: url }), /updated on the machine where it runs, stop the server there \(.*\) and start it again the way it was started$/)
})

test('mistakes are explained in one line', async () => {
  for (const args of [['fly'], ['show'], ['show', 'none.html'], ['reply', 'shop'], ['wait', 'nothing'], ['rename', 'shop'], ['rename', 'nothing', 'x'], ['restore'], ['restore', 'nothing'], ['show', '--bogus']]) {
    const { code, err } = await run(...args)
    assert.equal(code, 1, args.join(' '))
    assert.match(err, /^talkboard: .+\n$/, args.join(' '))
  }
})

test('one damaged record hides no other board, is named with its place, and is left as it is', { timeout: 60000 }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'talkboard-damaged-')), own = createTalkboard({ dir: home })
  await new Promise((r) => own.server.listen(0, '127.0.0.1', r))
  t.after(() => (own.server.close(), own.server.closeAllConnections(), rmSync(home, { recursive: true, force: true })))
  const ask = (...args) => new Promise((done) => execFile(process.execPath, [BIN, ...args], { cwd: home, env: { ...env, TALKBOARD_HOME: home, TALKBOARD_URL: `http://127.0.0.1:${own.server.address().port}` } }, (e, out, err) => done({ code: e?.code ?? 0, out, err })))
  for (const slug of ['orders', 'stock', 'routes', 'library']) own.store.show(slug, { source: `<p id="x">${slug}</p>`, title: slug })
  const file = join(own.store.dir, 'library', 'board.json'), whole = readFileSync(file, 'utf8')
  const { threads, ...part } = JSON.parse(whole)

  for (const [how, record] of Object.entries({ empty: '', 'cut off': whole.slice(0, whole.length / 2), 'without its threads': JSON.stringify(part) })) {
    writeFileSync(file, record)
    own.store.comment('orders', [{ key: '#x', label: 'x', text: `When it is ${how}?` }])

    const list = await ask('list')
    assert.deepEqual([list.code, ...list.out.matchAll(/^(\w+) {2}v1/gm)].map((m) => m[1] ?? m), [0, 'orders', 'routes', 'stock'], `${how}: the others are listed`)
    const comments = await ask('comments'), waited = await ask('wait', '--timeout', '1')
    for (const { out } of [comments, waited]) assert.match(out, new RegExp(`person: When it is ${how}\\?`))
    for (const { out } of [list, comments, waited]) assert.match(out, /"library" cannot be read.*boards\/library\/board\.json/, `${how}: somebody hears of it`)

    for (const args of [['comments', 'library'], ['wait', 'library', '--timeout', '1'], ['delete', 'library']]) assert.match((await ask(...args)).err, /"library" cannot be read/, `${how}: ${args[0]}`)
    writeFileSync(join(home, 'library.html'), '<p>drawn again</p>')
    assert.match((await ask('show', 'library.html', '--no-look')).err, /"library" cannot be read/)
    assert.equal(readFileSync(file, 'utf8'), record, `${how}: the file stays for whoever repairs it`)
  }

  writeFileSync(file, whole)
  const mended = await ask('list')
  assert.match(mended.out, /^library {2}v1/m)
  assert.doesNotMatch(mended.out, /cannot be read/)
})

/** A server of its own with one board, `library`, and commands that talk to it from another data folder. */
async function library(t) {
  const home = mkdtempSync(join(tmpdir(), 'talkboard-mend-')), own = createTalkboard({ dir: join(home, 'data') })
  await new Promise((r) => own.server.listen(0, '127.0.0.1', r))
  t.after(() => (own.server.close(), own.server.closeAllConnections(), rmSync(home, { recursive: true, force: true })))
  own.store.show('library', { source: '<p>shelves</p>' })
  const ask = (...args) => new Promise((done) => execFile(process.execPath, [BIN, ...args], { cwd: home, env: { ...env, TALKBOARD_HOME: join(home, 'elsewhere'), TALKBOARD_URL: `http://127.0.0.1:${own.server.address().port}` } }, (e, out, err) => done({ code: e?.code ?? 0, out, err })))
  return { home, ask, folder: join(own.store.dir, 'library'), file: join(own.store.dir, 'library', 'board.json') }
}

test('without a backup, what is said about a damaged record frees the name and keeps the drawings', { timeout: 60000 }, async (t) => {
  const { home, ask, folder, file } = await library(t)
  writeFileSync(file, '')
  const said = (await ask('list')).out
  assert.ok(said.includes(file), `the place on the server, in full: ${said}`)
  assert.equal(said.match(/Without one, move the folder (.+?) somewhere else/)?.[1], folder)

  renameSync(folder, join(home, 'aside'))
  assert.equal((await ask('list')).out, 'No boards yet.\n')
  assert.equal(readFileSync(join(home, 'aside', 'v1.html'), 'utf8'), '<p>shelves</p>')
  writeFileSync(join(home, 'library.html'), '<p>drawn again</p>')
  assert.equal((await ask('show', 'library.html', '--no-look')).code, 0)
  assert.match((await ask('list')).out, /^library {2}v1/)
})

test('a record that the server may not open is not to be replaced', { timeout: 60000, skip: process.getuid?.() === 0 && 'root may open everything' }, async (t) => {
  const { ask, file } = await library(t)
  chmodSync(file, 0)
  const said = (await ask('list')).out
  assert.match(said, /"library" cannot be read \(EACCES\)/)
  assert.doesNotMatch(said, /backup/)
  assert.match(said, /do not replace it/)
  chmodSync(file, 0o600)
  assert.match((await ask('list')).out, /^library {2}v1/)
})
