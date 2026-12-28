import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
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
      let text = ''
      for await (const part of res) text += part
      ok({ status: res.statusCode, headers: res.headers, text, json: () => JSON.parse(text) })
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
