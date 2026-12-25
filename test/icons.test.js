import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { iconsIn, searchIcons } from '../src/icons.js'

test('line icons come along; logos show once the person has installed the pack', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'talkboard-icons-'))
  process.env.TALKBOARD_HOME = home
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const source = '<div class="box" icon="database">a</div><h3 icon=slack>b</h3><p icon="postgres-db">c</p><p icon="constructor">d</p>'
  const before = iconsIn(source)
  assert.match(before.database.url, /^data:image\/svg/)
  assert.match(before.slack.problem, /no icon "slack".*npm install --prefix .*@iconify-json\/logos/, 'no company logo is shipped')
  assert.ok(before.constructor.problem)
  const sets = iconsIn('<p icon="color:robot"><p icon="flag:jp"><p icon="k8s:pod"><p icon="nope:x"><p icon="forklift">')
  assert.deepEqual(Object.values(sets).map((i) => i.kind), ['color', 'flag', 'k8s', undefined, 'line'])
  assert.deepEqual(searchIcons('hospital').filter((n) => n.endsWith('hospital')), ['hospital', 'building-hospital', 'color:hospital'])
  assert.deepEqual(['ipad', 'bluetooth', 'brand'].flatMap((w) => searchIcons(w)), [], 'nor the look of a product')

  const pack = join(home, 'node_modules/@iconify-json/logos')
  mkdirSync(pack, { recursive: true })
  writeFileSync(join(pack, 'icons.json'), JSON.stringify({ width: 256, height: 256, icons: { slack: { body: '<g id="word"/>' }, 'slack-icon': { body: '<g id="sign"/>' }, postgresql: { body: '' } } }))
  const after = iconsIn(source)
  assert.equal(after.slack.kind, 'logo')
  assert.match(decodeURIComponent(after.slack.url), /sign/, 'the sign, not the word mark')
  assert.match(after['postgres-db'].problem, /Close: .*postgresql/)
})
