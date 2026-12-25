import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cutsBox, placeLabel, route } from '../board/route.js'

const box = (x, y, w = 100, h = 60) => ({ x, y, w, h })
const cuts = (pts, wall) => pts.slice(1).some((p, i) => cutsBox([pts[i], p], wall))

test('neighbours are joined by one straight line', () => {
  assert.equal(route(box(0, 0), box(200, 0), [], [], 800).length, 2)
  assert.equal(route(box(0, 0), box(0, 200), [], [], 800).length, 2, 'the same boxes stacked on a phone')
})

test('an arrow goes around a box in its way', () => {
  const wall = box(200, 0)
  const pts = route(box(0, 0), box(400, 0), [wall], [], 800)
  assert.equal(cuts(pts, wall), false, JSON.stringify(pts))
})

test('an arrow stays on the board', () => {
  const pts = route(box(20, 0, 300), box(20, 400, 300), [box(20, 200, 300)], [], 340)
  assert.ok(pts.every(([x]) => x >= 0 && x <= 340), JSON.stringify(pts))
})

test('a second arrow does not lie on the first', () => {
  const [a, b] = [box(0, 0), box(200, 0)]
  const first = route(a, b, [], [], 800)
  assert.notDeepEqual(route(b, a, [], [first], 800), first.toReversed())
})

test('a label keeps clear of the bend of its own arrow', () => {
  const pts = [[0, 100], [80, 100], [80, 60], [160, 60]]
  const { x, y, beside } = placeLabel(pts, 100, 20, [], [], 800)
  assert.equal(beside && cuts(pts, { x: x - 50, y: y - 10, w: 100, h: 20 }), false, `${x},${y}`)
})
