import assert from 'node:assert/strict'
import { test } from 'node:test'
import { arrow, DOES, FLOW, reachOf } from '../board/arrows.js'
import { route } from '../board/route.js'

const LINES = {
  straight: [[0, 0], [120, 0]], short: [[0, 0], [0, 30]], bent: [[0, 0], [60, 0], [60, 90], [120, 90]],
  around: [[0, 0], [14, 0], [14, 200], [0, 200]],
}

test('every arrow draws on every line, as thick as asked', () => {
  for (const [line, pts] of Object.entries(LINES)) for (const does of [undefined, ...Object.keys(DOES)]) for (const flow of FLOW.keys()) for (const both of [false, true]) {
    const { parts, half } = arrow(pts, { does, flow: flow + 1, both }), what = `${line} ${does} ${flow + 1} ${both}`
    assert.ok(parts.length && parts.every(({ d }) => /^M[-\d.,eMLQAaZ ]+$/.test(d)), `${what}: ${JSON.stringify(parts)}`)
    assert.ok(Number.isFinite(half), what)
  }
})

test('a broad arrow turns far enough from the box for its head', () => {
  const box = (x, y) => ({ x, y, w: 100, h: 60 }), wall = [{ x: 60, y: 100, w: 100, h: 100 }]
  const last = (half) => ((pts) => Math.hypot(pts.at(-1)[0] - pts.at(-2)[0], pts.at(-1)[1] - pts.at(-2)[1]))(route(box(60, 0), box(60, 240), wall, [], 800, half))
  assert.ok(last(reachOf({ does: 'becomes' })) >= 38)
  assert.equal(last(0), 14)
})
