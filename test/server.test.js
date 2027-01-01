import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { gunzipSync } from 'node:zlib'
import { createTalkboard } from '../src/server.js'

const PUBLIC = 'https://talkboard.example.com'

async function start(t, options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'talkboard-test-'))
  const talkboard = createTalkboard({ dir, ...options })
  await new Promise((r) => talkboard.server.listen(0, '127.0.0.1', r))
  t.after(() => (talkboard.server.close(), talkboard.server.closeAllConnections(), rmSync(dir, { recursive: true, force: true })))
  const port = talkboard.server.address().port
  /** node:http, because fetch refuses to send a made-up Host. */
  const call = (path, { method = 'GET', headers = {}, body } = {}) => new Promise((ok, no) => {
    const req = request({ port, path, method, headers: { ...(body && { 'content-type': 'application/json' }), ...headers } }, async (res) => {
      const parts = []
      for await (const part of res) parts.push(part)
      const bytes = Buffer.concat(parts), text = bytes.toString()
      ok({ status: res.statusCode, headers: res.headers, bytes, text, json: () => JSON.parse(text) })
    })
    req.on('error', no).end(typeof body === 'string' ? body : body && JSON.stringify(body))
  })
  return { ...talkboard, call, port }
}

test('only this machine gets in without the key', async (t) => {
  const { call, key } = await start(t, { publicUrl: PUBLIC })
  const status = async (headers, path = '/api/boards') => (await call(path, { headers })).status
  assert.equal(await status({}), 200)
  assert.equal(await status({ host: 'talkboard.example.com' }), 401)
  assert.equal(await status({ host: 'evil.example' }), 401, 'a site that points its own name at 127.0.0.1')
  assert.equal(await status({ host: 'localhost', 'x-forwarded-for': '203.0.113.5' }), 401, 'a made-up Host through a proxy')
  assert.equal(await status({ host: 'talkboard.example.com', authorization: `Bearer ${key}` }), 200)
  assert.equal(await status({ host: 'talkboard.example.com', authorization: 'Bearer wrong' }), 401)

  const first = await call(`/x?key=${key}`, { headers: { host: 'talkboard.example.com' } })
  assert.equal(first.status, 303)
  assert.equal(first.headers.location, '/x', 'the key leaves the address bar')
  assert.match(first.headers['set-cookie'][0], /HttpOnly; SameSite=Lax; .*Secure/)
  assert.equal(await status({ host: 'talkboard.example.com', cookie: first.headers['set-cookie'][0].split(';')[0] }), 200)
})

test('--no-key opens the public address and nothing else', async (t) => {
  const { call } = await start(t, { publicUrl: PUBLIC, open: true })
  assert.equal((await call('/api/boards', { headers: { host: 'talkboard.example.com', 'x-forwarded-for': '100.64.0.9' } })).status, 200)
  assert.equal((await call('/api/boards', { headers: { host: 'evil.example' } })).status, 401)
})

test('other sites cannot write', async (t) => {
  const { call } = await start(t)
  const body = { source: '<h1>x</h1>' }
  assert.equal((await call('/api/boards/a', { method: 'PUT', body, headers: { origin: 'https://evil.example' } })).status, 403)
  assert.equal((await call('/api/boards/a', { method: 'PUT', body: JSON.stringify(body), headers: { 'content-type': 'text/plain' } })).status, 415)
  assert.equal((await call('/api/boards')).json().length, 0)
})

test('only the own pages and commands reach the API', async (t) => {
  const { call } = await start(t)
  await call('/api/boards/a', { method: 'PUT', body: { source: '<h1>x</h1>' } })
  await call('/api/boards/a/comments', { method: 'POST', body: { comments: [{ text: 'hello' }] } })
  const status = async (site, path) => (await call(path, { headers: { 'sec-fetch-site': site } })).status
  for (const site of ['cross-site', 'same-site']) for (const path of ['/api/wait?seconds=1', '/api/comments', '/api/boards', '/api/health']) assert.equal(await status(site, path), 403, `${site} ${path}`)
  for (const site of ['same-origin', 'none']) assert.equal(await status(site, '/api/boards'), 200, site)
  assert.equal((await call('/api/wait?seconds=1')).json().threads.length, 1, 'the comment still waits for the agent')
})

test('names and versions cannot leave the data folder', async (t) => {
  const { call } = await start(t)
  for (const name of ['..%2f..%2fetc', '.hidden', 'a%2fb', '%00', 'a'.repeat(81)]) {
    const { status } = await call(`/api/boards/${name}`, { method: 'PUT', body: { source: '<p>x</p>' } })
    assert.ok(status === 400 || status === 404, `${name} → ${status}`)
  }
  for (const path of ['/assets/..%2f..%2fpackage.json', '/app/..%2f..%2fpackage.json']) assert.doesNotMatch((await call(path)).text, /playwright-core/)
  assert.equal((await call('/%E0%A4%A')).status, 400)
})

test('a board cannot run its own scripts or reach the network', async (t) => {
  const { call } = await start(t)
  await call('/api/boards/a', { method: 'PUT', body: { source: '<h1>x</h1></script><script>alert(1)</script>' } })
  const { headers, text } = await call('/frame/a/1')
  const csp = headers['content-security-policy']
  assert.match(csp, /sandbox allow-scripts allow-popups$/)
  assert.doesNotMatch(csp, /allow-same-origin/)
  assert.match(csp, /default-src 'none'/)
  assert.match(csp, /script-src 127\.0\.0\.1:\d+\/assets\/;|script-src localhost:\d+\/assets\/;/)
  assert.match(csp, /font-src data: 127\.0\.0\.1:\d+\/assets\/;|font-src data: localhost:\d+\/assets\/;/)
  assert.equal(text.match(/<script type="application\/json"[^>]*>(.*?)<\/script>/)[1].includes('</'), false)
})

test('comments reach the agent once, answers reopen nothing', async (t) => {
  const { call } = await start(t)
  const comment = (comments) => call('/api/boards/a/comments', { method: 'POST', body: { comments } })
  assert.equal((await call('/api/wait?board=a&seconds=1')).status, 404, 'waiting on a board that does not exist')
  await call('/api/boards/a', { method: 'PUT', body: { source: '<p id="x">x</p>', title: 'A' } })
  await call('/api/boards/b', { method: 'PUT', body: { source: '<p>b</p>' } })

  const waiting = call('/api/wait?board=a&seconds=20')
  await new Promise((r) => setTimeout(r, 100))
  assert.equal((await call('/api/boards/a')).json().watched, true)
  assert.equal((await call('/api/boards/b')).json().watched, false)
  await comment([{ key: '#x', label: 'x', text: 'Why?', version: 1 }, { key: null, label: '', text: 'Nice' }])
  const { threads } = (await waiting).json()
  assert.deepEqual(threads.map((x) => [x.board, x.id, x.key, x.messages[0].text]), [['a', 1, '#x', 'Why?'], ['a', 2, null, 'Nice']])
  assert.deepEqual((await call('/api/wait?seconds=1')).json().threads, [], 'read once')

  await call('/api/boards/a/replies/1', { method: 'POST', body: { text: 'Because.', done: true } })
  await comment([{ thread: 1, text: 'Still why?' }])
  const again = (await call('/api/wait?seconds=1')).json().threads
  assert.deepEqual(again.map((x) => [x.id, x.done, x.messages.length]), [[1, false, 3]], 'a new comment reopens the thread')

  assert.equal((await comment([{ key: '#x', text: 'fine' }, { text: ' ' }])).status, 400)
  assert.equal((await call('/api/boards/a')).json().threads.length, 2, 'all or nothing')
})

test('an agent that hangs up while waiting loses no comment', async (t) => {
  const { call, port } = await start(t)
  await call('/api/boards/a', { method: 'PUT', body: { source: '<p>x</p>' } })
  const gone = new AbortController()
  const waiting = fetch(`http://127.0.0.1:${port}/api/wait?board=a`, { signal: gone.signal }).catch(() => 'gone')
  await new Promise((r) => setTimeout(r, 100))
  gone.abort()
  assert.equal(await waiting, 'gone')
  await new Promise((r) => setTimeout(r, 50))
  await call('/api/boards/a/comments', { method: 'POST', body: { comments: [{ text: 'hello' }] } })
  assert.equal((await call('/api/wait?seconds=1')).json().threads.length, 1)
})

test('the same source is not a new version', async (t) => {
  const { call } = await start(t)
  const put = async (source) => (await call(`/api/boards/${encodeURIComponent('図')}`, { method: 'PUT', body: { source } })).json().versions.length
  assert.deepEqual([await put('<p>1</p>'), await put('<p>1</p>'), await put('<p>2</p>')], [1, 1, 2])
})

test('the trash deletes a board for good after three days, and nothing else', async (t) => {
  const { store, call } = await start(t)
  const age = (id, change) => {
    const file = join(store.bin, id, 'board.json')
    writeFileSync(file, JSON.stringify(change(JSON.parse(readFileSync(file, 'utf8')))))
  }
  const ago = (hours) => new Date(Date.now() - hours * 3600_000).toISOString()
  const [young, old, legacy] = ['young', 'old', 'legacy'].map((slug) => (store.show(slug, { source: `<p>${slug}</p>` }), store.remove(slug).id))
  store.show('live', { source: '<p>live</p>' })
  mkdirSync(join(store.bin, 'my-notes'))
  writeFileSync(join(store.bin, 'my-notes', 'board.json'), '{"deleted":"2000-01-01T00:00:00.000Z"}')
  age(young, (b) => ({ ...b, deleted: ago(71) }))
  age(old, (b) => ({ ...b, deleted: ago(73) }))
  age(legacy, ({ deleted, ...b }) => b) // from a version that kept them without a limit

  const left = (await call('/api/trash')).json()
  assert.deepEqual(left.map((b) => b.slug), ['legacy', 'young'])
  assert.ok(Date.parse(left[0].until) - Date.now() > 71.9 * 3600_000, 'its three days start now')
  assert.deepEqual([young, old, legacy, 'my-notes'].map((id) => existsSync(join(store.bin, id))), [true, false, true, true])
  assert.ok(store.has('live'))

  assert.match((await call(`/frame/trash/${young}`)).headers['content-security-policy'], /sandbox allow-scripts/)
  for (const id of ['old', '..%2fboards%2flive', 'my-notes']) assert.equal((await call(`/api/trash/${id}/restore`, { method: 'POST' })).status, 404)
  assert.equal((await call('/api/trash/young/restore', { method: 'POST', headers: { origin: 'https://evil.example' } })).status, 403)
  assert.equal((await call('/api/trash/young/restore', { method: 'POST' })).status, 200)
  assert.ok(store.has('young'))
})

test('text travels compressed to whoever can read it, and arrives unchanged', async (t) => {
  const { call } = await start(t)
  const source = `<h1>Orders</h1>${'<p>注文を受け付ける</p>'.repeat(500)}`
  await call('/api/boards/orders', { method: 'PUT', body: { source, title: 'x'.repeat(100) } })
  for (let i = 0; i < 20; i++) await call('/api/boards/orders/comments', { method: 'POST', body: { comments: [{ text: 'Where does the order go after the payment?' }] } })
  for (const path of ['/assets/board.js', '/assets/board.css', '/assets/fonts.css', '/frame/orders/1', '/api/boards/orders', '/api/boards/orders/source']) {
    const plain = await call(path)
    assert.equal(plain.headers['content-encoding'], undefined, `${path}: not asked for`)
    for (const turn of ['first', 'again']) {
      const small = await call(path, { headers: { 'accept-encoding': 'gzip, deflate, br' } })
      assert.ok(small.bytes.length < plain.bytes.length / 2, `${path}, ${turn}: ${small.bytes.length} of ${plain.bytes.length} bytes`)
      assert.equal(small.headers['content-encoding'], 'gzip')
      assert.equal(small.headers.vary, 'accept-encoding')
      assert.equal(small.headers['content-security-policy'], plain.headers['content-security-policy'])
      assert.ok(gunzipSync(small.bytes).equals(plain.bytes), path)
    }
  }
  assert.equal((await call('/assets/board.js', { headers: { 'accept-encoding': 'gzip;q=0' } })).headers['content-encoding'], undefined, 'refused by the caller')
  await call('/api/boards/short', { method: 'PUT', body: { source: '注文を受け付ける'.repeat(60) } })
  assert.equal((await call('/api/boards/short/source', { headers: { 'accept-encoding': 'gzip' } })).headers['content-encoding'], 'gzip', '480 letters of three bytes each are more than 1000 bytes')
  assert.equal((await call('/api/health', { headers: { 'accept-encoding': 'gzip' } })).headers['content-encoding'], undefined, 'too short to gain from it')
  const font = (await call('/assets/fonts.css')).text.match(/[\w.-]+\.woff2/)[0]
  assert.equal((await call(`/assets/${font}`, { headers: { 'accept-encoding': 'gzip' } })).headers['content-encoding'], undefined, 'a font is compressed already')
})

test('others are answered while a board of megabytes is compressed', async (t) => {
  const { call } = await start(t)
  // Text that shrinks to almost nothing, so that the time goes into compressing and not into sending.
  const source = '<p>The order waits for its payment, then it is packed.</p>'.repeat(120_000)
  await call('/api/boards/orders', { method: 'PUT', body: { source } })
  let arrived = false, answered = 0
  const board = call('/frame/orders/1?small', { headers: { 'accept-encoding': 'gzip' } }).finally(() => (arrived = true))
  while (!arrived) {
    await call('/api/health')
    if (!arrived) answered++
  }
  const { headers, bytes } = await board
  assert.equal(headers['content-encoding'], 'gzip')
  assert.ok(gunzipSync(bytes).includes(source), 'the board arrives whole')
  assert.ok(answered >= 5, `${answered} other answers came while the board was on its way`)
})

test('a record that is damaged while agents wait ends only the wait for that board', async (t) => {
  const { store, call } = await start(t)
  for (const slug of ['orders', 'library']) store.show(slug, { source: `<p>${slug}</p>` })
  const both = call('/api/wait?board=library&board=orders&seconds=5'), one = call('/api/wait?board=orders&seconds=5')
  while (!(await call('/api/boards/library')).json().watched || !(await call('/api/boards/orders')).json().watched) await new Promise((r) => setTimeout(r, 20))
  await new Promise((r) => setTimeout(r, 200))
  writeFileSync(join(store.dir, 'library', 'board.json'), '')

  const sent = await call('/api/boards/orders/comments', { method: 'POST', body: { comments: [{ text: 'When does it leave?' }] } }).catch((e) => e)
  assert.equal(sent.status, 200)
  const [ended, heard] = await Promise.all([both, one])
  assert.match(ended.json().error ?? 'no error', /"library" cannot be read/)
  assert.deepEqual(heard.json().threads.map((x) => x.messages[0].text), ['When does it leave?'])
})

test('a record with a message that has no words hides no other board', async (t) => {
  const { store, call } = await start(t)
  for (const slug of ['orders', 'library']) store.show(slug, { source: `<p>${slug}</p>` })
  store.comment('library', [{ text: 'Which shelf?' }])
  const file = join(store.dir, 'library', 'board.json'), whole = JSON.parse(readFileSync(file, 'utf8'))
  for (const message of [null, { by: 'person' }]) {
    writeFileSync(file, JSON.stringify({ ...whole, threads: [{ ...whole.threads[0], messages: [message] }] }))
    const list = await call('/api/boards')
    assert.equal(list.status, 200)
    assert.deepEqual(list.json().map((b) => b.slug), ['orders'])
    assert.match((await call('/api/health')).json().damaged.join(), /"library" cannot be read/)
  }
})
