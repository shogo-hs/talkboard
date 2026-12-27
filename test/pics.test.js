import assert from 'node:assert/strict'
import { test } from 'node:test'
import { drawPic, picWords, searchPics } from '../board/pics.js'

const words = Object.values(picWords()).flat()
const whole = (svg) => {
  const open = []
  for (const [, end, tag, self] of svg.matchAll(/<(\/?)(\w+)[^>]*?(\/?)>/g)) if (end) assert.equal(open.pop(), tag)
    else if (!self) open.push(tag)
  assert.deepEqual(open, [])
  assert.doesNotMatch(svg, /undefined|NaN|\[object|=>/)
}

test('every word is there once, and draws whatever it is put with', () => {
  assert.equal(new Set(words).size, words.length)
  const { who, face, act, colour, state, level, ...things } = picWords()
  assert.match(drawPic('person', { sign: 'sold out today' }).svg, /viewBox="0 0 2\d\d/, 'a sign grows with its words')
  for (const w of who) for (const more of ['', ...face, ...act]) whole(drawPic(`${w} ${more} map key`, { id: 'a' }).svg)
  for (const t of Object.values(things).flat()) for (const more of ['', ...colour, ...state, ...level]) {
    const { svg, problem } = drawPic(`${t} ${more}`)
    assert.equal(problem, undefined)
    whole(svg)
  }
})

test('what it cannot draw is said, and the rest is drawn', () => {
  const { svg, problem } = drawPic('robot wory map')
  assert.match(problem, /no "wory"\. Close: worry/)
  assert.match(svg, /aria-label="map"/)
  assert.match(drawPic('red robot').problem, /put "red" after/)
  assert.match(drawPic('robot map key fire').problem, /too much/)
  assert.match(drawPic('robot person').problem, /more than one who/)
  assert.match(drawPic('server happy').problem, /only people and robots/)
  assert.equal(drawPic('constructor').svg, undefined)
  assert.equal(drawPic('').svg, undefined)
})

test('a name of its own for what is held; other names lead to the same picture', () => {
  assert.match(drawPic('ai mail', { id: 'x"y' }).svg, /id="x&quot;y\.letter"/)
  assert.match(drawPic('person', { sign: '<b>' }).svg, /&lt;b&gt;<\/text>/)
  assert.equal(searchPics('bot')[0], 'robot')
})
