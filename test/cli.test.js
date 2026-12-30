// The agent's side, as the agent runs it.
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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

test('the check says what came out in another arrangement than it was written for, and what it tells you to write is right', { timeout: 60000 }, async () => {
  const people = (...names) => names.map((n) => `<div id="${n}" pic="person"><strong>${n}</strong>waits here</div>`).join('')
  const names = ['Ana', 'Ben', 'Cleo', 'Dan', 'Eve']
  const row = (style) => `<div class="row"${style}>${people(...names)}</div>${names.slice(1).map((n, i) => `<tb-link from="${names[i]}" to="${n}">a heavy parcel</tb-link>`).join('')}`
  const cast = (style) => `<div class="row top"><div class="group" id="queue"${style}><h3>Queue</h3><div class="cast">${people('Finn', 'Gil', 'Hana')}</div></div><div class="box">Counter</div></div>`
  const notes = (style) => `<div class="note">Open on Sunday?</div><div class="note"${style}>Who has the key?</div>`
  const look = async (name, html) => {
    writeFileSync(join(dir, `${name}.html`), `<h1>Parcels</h1>${html}`)
    return (await run('look', `${name}.html`)).out.split('\n').filter((l) => /^(fix|ERROR)/.test(l))
  }
  const [bad, good] = await Promise.all([look('bad', row('') + cast('') + notes('')), look('good', row(' style="--pic: 88px"') + cast(' style="min-width: min(100%, 376px)"') + notes(' style="margin-top: 24px"'))])
  assert.equal(bad.length, 3, bad.join('\n'))
  assert.match(bad.join('\n'), /\(pc\) .*"Eve" dropped to the next line.*style="--pic: 88px"/)
  assert.match(bad.join('\n'), /\(pc\) The 3 things in the \.cast with "Finn" stand in one column\. Put style="min-width: min\(100%, 376px\)" on "Queue"/)
  assert.match(bad.join('\n'), /\(pc, phone\) "Open on Sunday\?" and "Who has the key\?" touch\. Put style="margin-top: 24px" on the second/)
  assert.deepEqual(good, [])

  // Outside a row there is no width to put on a part of it, and a column with room beside it was meant.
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
  const teams = (style) => `<div class="row">${['north', 'south', 'west'].map((id) => `<div class="group" id="${id}"${style}><h3>${id}</h3><div class="cast">${people('Ana', 'Ben', 'Cleo')}</div></div>`).join('')}</div><tb-link from="north" to="south"></tb-link><tb-link from="south" to="west"></tb-link>`
  const meant = `<div class="row"><div class="cast" style="grid-template-columns: 1fr; max-width: 180px">${people('Lea', 'Max')}</div><div class="box">Counter</div></div>`
  const note = (style) => `<div class="note"${style}>Open on Sunday?</div><a href="https://example.com">Opening hours</a>`
  const words = (style) => `<p${style}>https://example.com/orders/2026/deliveries/warehouse-north/shelf-0042/parcel-000123456789</p>`
  const code = (style) => `<pre${style}>send_parcel(order, to='north', by='van', on='Monday', note='ring twice')</pre>`
  const look = async (name, html) => {
    writeFileSync(join(dir, `${name}.html`), `<h1>Parcels</h1>${html}`)
    return (await run('look', `${name}.html`)).out.split('\n').filter((l) => /^(fix|ERROR)/.test(l))
  }
  const asTold = (found, about) => ` ${found.find((l) => about.test(l))?.match(/style="[^"]+"/)?.[0]}`

  const found = await look('told', meant + teams('') + note('') + words(''))
  assert.deepEqual(found.filter((l) => /Lea/.test(l)), [])
  assert.match(found.join('\n'), /"Open on Sunday\?" and "Opening hours" touch\. Put style="\S+ 24px" on the first/)
  assert.match(found.join('\n'), /The words "https:.+" stick out/)
  assert.deepEqual(await look('mended', meant + teams(asTold(found, /one column/)) + note(asTold(found, /touch/)) + words(asTold(found, /stick out/))), [])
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

test('mistakes are explained in one line', async () => {
  for (const args of [['fly'], ['show'], ['show', 'none.html'], ['reply', 'shop'], ['wait', 'nothing'], ['rename', 'shop'], ['rename', 'nothing', 'x'], ['restore'], ['restore', 'nothing'], ['show', '--bogus']]) {
    const { code, err } = await run(...args)
    assert.equal(code, 1, args.join(' '))
    assert.match(err, /^talkboard: .+\n$/, args.join(' '))
  }
})
