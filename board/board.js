// Runs inside the sandboxed board frame: draws Mermaid and arrows, finds what was pointed at, shows marks, reports problems.
import { arrow, DOES, FLOW, reachOf } from './arrows.js'
import { drawChart } from './charts.js'
import { drawPic } from './pics.js'
import { cutsBox, pathData, placeLabel, route } from './route.js'

const root = document.getElementById('tb-board')
const data = JSON.parse(document.getElementById('tb-data').textContent)
const NS = 'http://www.w3.org/2000/svg'
const SOLID = '.box, .db, .person, .note, tb-say, [pic]:not(p, h1, h2, h3, li, td, th, span, strong, small, .group)'
const AUTO = `${SOLID}, tb-slide, .group, h1, h2, h3, p, li, th, td, figure, img, text, .edgeLabel, .messageText, .tb-label`
const problems = []
const problem = (kind, message, level = 'warn') => problems.push({ kind, level, message })
const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim()
const short = (s, n = 40) => (s.length > n ? s.slice(0, n - 1) + '…' : s)
const tell = (msg) => parent !== window && parent.postMessage({ tb: 1, ...msg }, '*')

// ---------------------------------------------------------------- names: every object a person can point at gets a key

const internals = '.tb-icon, defs *, marker *, clipPath *, mask *, pattern *, style, script, template, tb-link, #tb-lines, #tb-lines path:not([data-link])'
const DRAWN = 'g.node, g.cluster, g.actor-top, g.actor-bottom, g.mindmap-node'
const mermaidName = (el) => el.dataset?.id?.replace(/^n:/, '') ?? el.id.match(/(?:flowchart|state|entity|classId|requirement)-(.+?)-\d+$/)?.[1] ?? el.id.replace(/^tb-mermaid-\d+-/, '')

/** Gives [key, element] pairs. Explicit ids win, so comments survive redraws; other text is addressed by its words. */
function* objects(scope) {
  const seen = new Map()
  const unique = (key) => {
    const n = (seen.get(key) ?? 0) + 1
    seen.set(key, n)
    return n === 1 ? key : `${key}@${n}`
  }
  for (const el of scope.querySelectorAll('*')) {
    if (el.matches(internals) || el.closest('#tb-marks')) continue
    const chart = el.closest('tb-chart')
    if (chart) { // the chart, and every bar, dot or line in it by its name
      const own = chart.id ? `#${chart.id}` : `~${short(chart.getAttribute('title') || chart.getAttribute('type') || 'chart', 60)}`
      if (el === chart) yield [unique(own), el]
      else if (el.dataset.mark) yield [unique(`${own}/${el.dataset.mark}`), el]
      continue
    }
    const drawn = el.closest('.mermaid svg')
    if (drawn) {
      if (el.matches(DRAWN) && mermaidName(el)) yield [unique('#' + mermaidName(el)), el]
      else if (el.matches('text, .edgeLabel, .messageText') && clean(el.textContent) && !el.parentElement.closest(`${DRAWN}, .edgeLabel, text`)) yield [unique('~' + short(clean(unwrapped.get(el)?.key ?? el.textContent), 60)), el]
      continue
    }
    if (el.dataset?.link) yield [unique('#' + el.dataset.link), el]
    else if (el.id && !el.matches('pre.mermaid')) yield [unique('#' + el.id), el]
    else if (el.matches(AUTO) && !el.parentElement.closest(`${SOLID}, li, td, th, text, g[id]`)) {
      const words = clean(el.matches('.group, tb-slide') ? el.getAttribute('name') ?? el.querySelector('h1, h2, h3')?.textContent : el.getAttribute('alt') ?? el.textContent)
      if (words) yield [unique('~' + short(words, 60)), el]
    }
  }
}

const sources = new WeakMap() // what each Mermaid drawing was drawn from

/** What Mermaid draws for #quot; #35; and &lt; in its source. */
const decoded = (text) => {
  const area = document.createElement('textarea')
  area.innerHTML = text.replaceAll('<', '&lt;').replace(/#(\w+);/g, (_, name) => `&${/^\d/.test(name) ? '#' : ''}${name};`)
  return area.value
}

/** Does this piece of an SVG text stand away from the words before it? Letters are also set piece by piece, and Mermaid cuts a long line anywhere where words have no spaces. */
function apart(piece) {
  const text = piece.closest('text'), walk = document.createTreeWalker(text, NodeFilter.SHOW_TEXT), near = []
  while (walk.nextNode()) if (walk.currentNode.data.trim()) {
    if (piece.contains(walk.currentNode)) {
      near[1] = walk.currentNode
      break
    }
    near[0] = walk.currentNode
  }
  if (!near[0] || !near[1]) return false
  const source = sources.get(piece.closest('div.mermaid')) // without the brackets that Mermaid puts around a condition
  if (source) return !source.includes(near[0].data.match(/\S*$/)[0].replace(/^\[/, '').slice(-8) + near[1].data.match(/^\S*/)[0].replace(/\]$/, '').slice(0, 8))
  const [a, b] = near.map((node) => {
    const range = document.createRange()
    range.selectNodeContents(node)
    return range.getBoundingClientRect()
  })
  const high = Math.min(a.height, b.height)
  return Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) < high / 2 || b.left - a.right > high / 5
}

/** The words of an object as they read, with a space where a line or a cell ends. Keys do not use this: old comments would lose their marks. */
const wordsOf = (el) => {
  if (!(el instanceof SVGElement)) {
    // innerText has the capitals of text-transform, and the agent looks for the words it wrote. Only there: to change anything makes the browser paint again.
    const changed = [el, ...el.querySelectorAll('*')].some((x) => getComputedStyle(x).textTransform !== 'none')
    el.toggleAttribute('data-as-written', changed)
    const words = el.innerText?.trim()
    el.toggleAttribute('data-as-written', false)
    return words || el.textContent // what is hidden has no innerText
  }
  return unwrapped.get(el)?.reads ?? [...el.childNodes].map((n) => (n.nodeType === 3 ? n.data : n.nodeType !== 1 ? '' : n.matches('text, foreignObject') ? ` ${wordsOf(n)} ` : n.matches('text tspan[x]') && apart(n) ? ` ${wordsOf(n)}` : wordsOf(n))).join('')
}

const labelOf = (el) => {
  const head = el.querySelector(':scope > h1, :scope > h2, :scope > h3, :scope > strong, :scope > title')
  const name = el.getAttribute('aria-label') ?? (el.matches('tb-slide') ? el.getAttribute('name') : null) ?? el.getAttribute('alt') ?? (el.matches('tb-chart') ? el.getAttribute('title') || el.getAttribute('type') : null) ?? (head && wordsOf(head))
  return short(clean(name || wordsOf(el)) || el.id)
}

// ---------------------------------------------------------------- icons

function drawIcons() {
  for (const el of root.querySelectorAll('[icon]')) {
    const { url, kind, problem: wrong } = data.icons[el.getAttribute('icon')] ?? {}
    if (wrong) problem('icon', wrong)
    if (!url) continue
    const icon = document.createElement('i')
    icon.className = `tb-icon ${kind}`
    icon.style.setProperty('--i', `url("${url}")`)
    // In a box the icon stands at the left, whatever the box contains; elsewhere it leads the words.
    if (el.matches('.box, .db, .person')) el.append(icon)
    else el.prepend(icon)
  }
}

/** count="3/10": ten of them, seven faint. */
function many(svg, count) {
  const [, some, all = some] = count.match(/^\s*(\d+)\s*(?:\/\s*(\d+)\s*)?$/) ?? []
  if (!(all >= 1 && all <= 100 && Number(some) <= all)) return problem('pic', `count="${count}": write how many, "7" or "3/10", up to 100`), svg
  return `<span class="tb-count" role="img" aria-label="${some}/${all}" style="--n:${all <= 5 ? all : all <= 10 ? Math.ceil(all / 2) : 10}">${Array.from({ length: all }, (_, i) => (i < some ? svg : svg.replace('class="tb-pic"', 'class="tb-pic faint"'))).join('')}</span>`
}

/** A schedule: ticks="Apr(1w 2w) May(1w 2w)" stands over the lanes, now="3 today" is a line down, arrows makes chevrons of the work. What has --at is a diamond, with or without arrows. */
function drawSchedule() {
  const add = (parent, name, text, css = {}) => {
    const el = parent.appendChild(document.createElement('span'))
    el.className = name
    el.textContent = text
    for (const [key, value] of Object.entries(css)) el.style.setProperty(key, value)
    return el
  }
  for (const el of root.querySelectorAll('tb-lanes[ticks]')) {
    const row = document.createElement('div'), ticks = [...el.getAttribute('ticks').matchAll(/([^\s()]+)(?:\s*\(([^)]*)\))?/g)].map(([, name, fine]) => ({ name, fine: fine?.trim().split(/\s+/) ?? [] }))
    row.className = 'tb-ticks'
    add(row, '', '')
    let col = 2
    for (const { name, fine } of ticks) {
      add(row, '', name, { '--col': col, '--wide': fine.length || 1 })
      fine.forEach((text, i) => add(row, 'tb-fine', text, { '--col': col + i }))
      col += fine.length || 1
    }
    el.style.setProperty('--ticks', col - 2)
    if (!el.style.getPropertyValue('--span')) el.style.setProperty('--span', col - 2)
    el.prepend(row)
  }
  for (const el of root.querySelectorAll('tb-lanes[now]')) {
    const [, at, name] = el.getAttribute('now').match(/^\s*([\d.]+)\s*(.*)$/) ?? [], span = Number(getComputedStyle(el).getPropertyValue('--span'))
    if (!(at <= span)) { problem('schedule', `now="${el.getAttribute('now')}": write a number from 0 to ${span}, and a name if you like, as in now="3 today"`); continue }
    const line = document.createElement('div')
    line.className = 'tb-now'
    line.style.setProperty('--now', at)
    add(line, '', name || 'today')
    el.append(line)
  }
  for (const lanes of root.querySelectorAll('tb-lanes')) placeWork(lanes)
  for (const el of root.querySelectorAll('tb-lanes[arrows] > :not(.tb-ticks, .tb-now) > :not(:first-child), tb-lanes > * > .tb-mark')) {
    const words = document.createElement('span')
    words.className = 'tb-words'
    words.append(...el.childNodes)
    el.append(words)
  }
}

/** Puts all work where its numbers say, and reports the numbers that cannot be drawn. A grid has only whole columns, so a lane with a fraction gets one column for each stretch between two of its points. A --span that is not a plain number keeps the whole columns. */
function placeWork(lanes) {
  const read = (el, name) => getComputedStyle(el).getPropertyValue(name).trim(), number = (text) => (text ? Number(text) : NaN)
  const span = number(read(lanes, '--span')) || Infinity, arrows = lanes.hasAttribute('arrows'), within = (x) => Math.min(Math.max(x, 0), span)
  const axis = `but the axis goes from 0 to ${span}. Correct it, or count the axis in the same units with --span on the <tb-lanes>`
  for (const row of lanes.querySelectorAll(':scope > :not(.tb-ticks, .tb-now)')) {
    const work = [], own = []
    for (const el of [...row.children].slice(1)) {
      const css = getComputedStyle(el), [day, start, end] = ['--at', '--from', '--to'].map((name) => read(el, name)), [at, from, to] = [day, start, end].map(number)
      const wrong = (why) => problem('schedule', `"${labelOf(el) || labelOf(row)}" ${why}`)
      if (css.display === 'none') continue
      // Without arrows, a --at next to --from and --to, in other units or on what the board puts somewhere itself belongs to the CSS of the board.
      const placed = css.gridColumnStart !== 'auto' || css.position === 'absolute'
      if (day && (arrows || (Number.isNaN(from + to) && !Number.isNaN(at) && !placed))) {
        if (Number.isNaN(at)) wrong(`has --at: ${day}. Write a plain number, counted from the left edge`)
        else if (at !== within(at)) wrong(`is at ${at}, ${axis}`)
        el.classList.add('tb-mark')
        work.push({ el, day: true, points: [within(at || 0)] })
      } else if (Number.isNaN(from + to)) {
        if (day && placed) wrong(`has --at: ${day}, but stands where its own grid-column or position puts it. Remove that to get a diamond at its time, or remove --at`)
        else if (day) wrong(`has --at: ${day}. Write a plain number, counted from the left edge`)
        else if (start || end || css.gridColumnStart === 'auto') wrong('needs --from and --to, as plain numbers')
        else own.push(wrong)
      } else {
        if (from !== within(from) || to !== within(to)) wrong(`goes from ${from} to ${to}, ${axis}`)
        else if (to <= from) wrong(`goes from ${from} to ${to}. --to must be more than --from; one moment is --at`)
        work.push({ el, points: [from, to].map(within).sort((a, b) => a - b) })
      }
    }
    const points = [...new Set([0, span, ...work.flatMap((w) => w.points)])].sort((a, b) => a - b), whole = span === Infinity || points.every(Number.isInteger)
    const line = (x) => (whole ? x : points.indexOf(x)) + 2
    // The columns of such a lane are not the units of --span, so a grid-column written by hand lands elsewhere.
    if (!whole) for (const wrong of own) wrong('has its own grid-column, which does not count the units of --span in a lane with a fraction. Write --from and --to instead')
    if (!whole) row.style.gridTemplateColumns = `var(--name, 4.5em) ${points.slice(1).map((x, i) => `minmax(0, ${x - points[i]}fr)`).join(' ')}`
    for (const { el, day, points: [from, to] } of work) {
      // The middle of a diamond is on the line between two columns.
      if (day) Object.assign(el.style, from > 0 ? { gridColumn: `${line(from) - 1}`, justifySelf: 'end', marginRight: '-10px' } : { gridColumn: '2', justifySelf: 'start', marginLeft: '-10px' })
      else if (!whole) el.style.gridColumn = `${line(from)} / ${line(to)}`
    }
  }
}

/** How light a colour is, as a browser gives it: 0 is black, 255 is white. */
const lightness = (color) => {
  const [r, g, b] = color.match(/[\d.]+/g) ?? [] // "none" has no numbers, and is then not far from any other colour
  return 0.3 * r + 0.59 * g + 0.11 * b
}
const farApart = (a, b) => Math.abs(lightness(a) - lightness(b)) > 128

/** Words on the paper lose the colours that were meant for the bar: `own` is the colour for all of them, and the parts far from `color`, that of other words here, follow it. What brings its ground along stays as it was. */
function colourOnPaper(words, color, own) {
  const parts = [...words.querySelectorAll('*')]
  for (const part of parts) {
    part.removeAttribute('data-off-bar')
    part.style.removeProperty('--off-bar')
  }
  const was = parts.map((part) => getComputedStyle(part).color)
  words.style.color = own
  for (const [i, part] of parts.entries()) {
    let ground = part
    while (ground !== words && !isPainted(getComputedStyle(ground))) ground = ground.parentElement
    const keeps = ground === part && getComputedStyle(part).color !== was[i]
    if (keeps) part.style.setProperty('--off-bar', was[i])
    part.toggleAttribute('data-off-bar', keeps || (ground === words && farApart(was[i], color)))
  }
}

/** Is a bar too narrow for its words? They pile up in four lines or more, a word is cut in two, or they stick out at the side. */
function crushed(el) {
  const css = getComputedStyle(el), room = el.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight)
  const range = document.createRange(), walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  let lines = 0, last, cut = false
  const count = () => {
    for (const r of range.getClientRects()) if (r.width > 0) {
      const middle = (r.top + r.bottom) / 2
      if (!(Math.abs(middle - last) < r.height / 2)) lines++
      last = middle
    }
    return lines
  }
  while (walk.nextNode()) for (const m of walk.currentNode.data.matchAll(/[\p{Script=Latin}\p{M}\d]{2,}/gu)) {
    range.setStart(walk.currentNode, m.index)
    range.setEnd(walk.currentNode, m.index + m[0].length)
    lines = 0
    last = NaN
    cut ||= count() > 1
  }
  lines = 0
  last = NaN
  walk.currentNode = el
  while (walk.nextNode()) {
    range.selectNodeContents(walk.currentNode)
    count()
  }
  return cut || (lines >= 4 && room < 96) || (lines > 0 && el.scrollWidth > el.clientWidth + 2)
}

/** The bars without room for their words, but not where the board laid out the lane itself, nor where the words would be in the way under the bar. */
function crushedBars(lanes) {
  const joined = new Set([...root.querySelectorAll('tb-link')].flatMap((l) => [l.getAttribute('from'), l.getAttribute('to')]))
  return [...lanes.querySelectorAll(':scope > :not(.tb-ticks, .tb-now)')].flatMap((row) => {
    const own = (el) => { const css = getComputedStyle(el); return /absolute|fixed/.test(css.position) || (css.gridRowStart !== 'auto' && !row.querySelector(':scope > .tb-mark')) }
    const bars = [...row.children].slice(1).filter((el) => !el.matches('.tb-mark'))
    if (getComputedStyle(row).display !== 'grid' || bars.some(own)) return []
    return bars.filter((el) => getComputedStyle(el).overflow === 'visible' && getComputedStyle(el).writingMode === 'horizontal-tb' && !el.querySelector('svg, img, canvas, tb-chart') && !joined.has(el.id) && crushed(el))
  })
}

/** Puts words back into their bars. */
function wordsBack() {
  for (const bar of root.querySelectorAll('tb-lanes .tb-under')) {
    bar.classList.remove('tb-under')
    bar.firstElementChild.replaceWith(...bar.firstElementChild.childNodes)
  }
  for (const row of root.querySelectorAll('tb-lanes > .tb-low')) {
    row.classList.remove('tb-low')
    for (const el of [...row.children].slice(1)) el.style.gridRow = ''
  }
}

/** How far the content of a slide reaches over its source line. */
function overSource(slide) {
  const source = slide.querySelector(':scope > small:last-child')
  return source ? Math.max(0, ...[...slide.children].filter((el) => el !== source && !el.matches('tb-band[side]')).map((el) => at(el).bottom - at(source).top)) : 0
}

/** Gives a function that finds which of the lanes no longer fit where they stand, as they did when this was asked. */
function outgrown(all) {
  const over = (lanes) => {
    const place = lanes.closest('tb-slide') ?? root
    return [overSource(place), ...[place, ...place.querySelectorAll(HTML)].map((el) => (el.clientHeight && !el.closest('tb-lanes') ? Math.max(0, el.scrollHeight - el.clientHeight) : 0))]
  }
  const before = all.map(over)
  return () => all.filter((lanes, i) => over(lanes).some((x, j) => x > before[i][j] + 2))
}

/** Puts the words of crushed bars under them; gives a function that finds the lanes which then no longer fit where they stand. */
function wordsUnder(stay) {
  const found = [...root.querySelectorAll('tb-lanes:not([arrows])')].filter((lanes) => !stay.includes(lanes)).map((lanes) => [lanes, crushedBars(lanes)]).filter(([, bars]) => bars.length)
  const tooHigh = outgrown(found.map(([lanes]) => lanes))
  for (const [, bars] of found) for (const el of bars) {
    const words = document.createElement('span'), { color } = getComputedStyle(el.parentElement)
    words.className = 'tb-words'
    words.style.color = getComputedStyle(el).color === color ? '' : color // white on a dark bar
    words.append(...el.childNodes)
    el.append(words)
    el.classList.add('tb-under')
    colourOnPaper(words, color, words.style.color)
    el.parentElement.classList.add('tb-low')
  }
  return tooHigh
}

/** The words of a chevron that is too short for them stand under it, never past the edge; what would touch goes one row down. */
function fitWords(stay = [], whole = []) {
  wordsBack()
  const cut = new Set() // the lanes with a chevron that a word runs out of
  const width = (el) => el.getBoundingClientRect().width
  for (const row of root.querySelectorAll('.tb-ticks')) {
    // Weeks too narrow for "1w" show "1", or nothing.
    const fine = [...row.querySelectorAll('.tb-fine')]
    const fits = () => fine.every((el) => el.scrollWidth <= el.clientWidth + 1)
    for (const el of fine) { el.dataset.full ??= el.textContent; el.textContent = el.dataset.full }
    if (!fits()) for (const el of fine) el.textContent = el.dataset.full.match(/\d+/)?.[0] ?? ''
    if (!fits()) for (const el of fine) el.textContent = ''
  }
  for (const name of root.querySelectorAll('.tb-now > span')) {
    const lane = name.closest('tb-lanes').getBoundingClientRect(), x = name.parentElement.getBoundingClientRect().left, w = width(name)
    name.style.setProperty('--back', `${Math.min(Math.max(-w / 2, lane.left - x), lane.right - x - w)}px`)
  }
  const tooHigh = wordsUnder(stay)
  for (const lane of root.querySelectorAll('tb-lanes > :has(> * > .tb-words)')) {
    const { left: start, right: edge } = lane.getBoundingClientRect(), rows = [], name = document.createRange()
    name.selectNodeContents(lane.firstElementChild)
    const { color } = getComputedStyle(lane), onPaper = (el, words) => colourOnPaper(words, color, farApart(getComputedStyle(el).color, color) ? 'var(--t, var(--blue))' : '')
    const beside = lane.firstElementChild.querySelector(':scope > .tb-pic') ? 3 : 1 // the rows its name takes
    for (const el of lane.querySelectorAll(':scope > :not(:first-child)')) {
      const words = el.querySelector(':scope > .tb-words'), { left, right } = el.getBoundingClientRect()
      let from = left, to = right
      // Never above something earlier that it touches: read downwards, the order stays.
      const below = () => rows.findLastIndex((taken) => taken.some(([a, b]) => to > a + 1 && from < b - 1)) + 1
      if (el.classList.contains('tb-mark')) {
        const stand = (back) => {
          const need = words.textContent ? width(words) + 6 : 0
          el.classList.toggle('tb-left', back)
          ;[from, to] = back ? [left - need, right] : [left, right + need]
        }
        Object.assign(words.style, { width: '', maxWidth: '', whiteSpace: '', color: '' })
        if (isPainted(getComputedStyle(words))) onPaper(el, words)
        el.style.minHeight = ''
        stand(false)
        if (to > edge) stand(true)
        // Words too long for either side would cover the name of the lane: they break into lines on the wider side.
        const end = name.getBoundingClientRect().right
        if (from + 4 < (below() < beside ? end : start)) {
          const before = left - end, after = edge - right
          Object.assign(words.style, { width: 'max-content', maxWidth: `${Math.max(before, after) - 6}px`, whiteSpace: 'normal' })
          stand(before > after)
          el.style.minHeight = `${Math.max(32, words.getBoundingClientRect().height)}px`
        }
      } else if (el.matches('.tb-under')) {
        const axis = lane.firstElementChild.getBoundingClientRect().right, after = edge - left - el.clientLeft
        Object.assign(words.style, { maxWidth: '', whiteSpace: 'nowrap' })
        words.style.setProperty('--back', '0px')
        // Past the edge, words break between two of them if two lines are enough, or else move left, but never over the name of the lane.
        const line = width(words), breakAt = (most) => { Object.assign(words.style, { maxWidth: `${most}px`, whiteSpace: 'normal' }); return words.scrollWidth <= words.clientWidth + 1 }
        words.style.overflowWrap = 'normal'
        if (line > after && !(after >= 56 && line <= after * 1.8 && breakAt(after))) {
          words.style.overflowWrap = ''
          breakAt(edge - axis)
        }
        const back = Math.min(0, after - width(words))
        words.style.setProperty('--back', `${back}px`)
        el.style.setProperty('--below', `${Math.ceil(words.getBoundingClientRect().height) + 4}px`)
        from += back
        to = Math.max(right, from + width(words) + 4)
      } else if (words) {
        const css = getComputedStyle(el)
        el.classList.remove('tb-short')
        Object.assign(words.style, { maxWidth: '', whiteSpace: '', color: '' })
        el.style.whiteSpace = 'nowrap'
        const room = el.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight), wide = width(words)
        el.style.whiteSpace = ''
        // In two lines they fit only if each word does: what runs past the tip is paper on paper.
        const lanes = lane.parentElement, twoLines = room >= 48 && wide <= room * 1.8, runsOut = wide > room && twoLines && width(words) > room + 6
        if (runsOut && !stay.includes(lanes)) cut.add(lanes)
        const short = wide > room && (!twoLines || (runsOut && whole.includes(lanes)))
        el.classList.toggle('tb-short', short)
        if (short) onPaper(el, words)
        // Past the edge, words break into two lines if that is enough, or else move left.
        const past = short && width(words) > edge - left
        if (past && edge - left >= 56 && width(words) <= (edge - left) * 1.8) Object.assign(words.style, { maxWidth: `${edge - left}px`, whiteSpace: 'normal' })
        const need = width(words), back = short ? Math.min(0, edge - left - need) : 0
        words.style.setProperty('--back', `${back}px`)
        from += back
        if (short) to = Math.max(right, from + need + 8)
      }
      const row = below()
      ;(rows[row] ??= []).push([from, to])
      el.style.gridRow = row + 1
    }
  }
  const high = tooHigh()
  if (high.length) return fitWords([...stay, ...high], whole)
  // Words under chevrons make the lanes higher, so they go there only where that fits.
  const more = [...cut].filter((lanes) => !whole.includes(lanes))
  if (!more.length) return
  const tooMuch = outgrown(more)
  fitWords(stay, [...whole, ...more])
  const back = tooMuch()
  if (back.length) fitWords([...stay, ...back], [...whole, ...more].filter((lanes) => !back.includes(lanes)))
}

/** How far the words of a name reach past the edge of their column, if they come within 3px of the work beside them. */
function touchesWork(name) {
  const lines = [], words = document.createRange(), walk = document.createTreeWalker(name, NodeFilter.SHOW_TEXT)
  while (walk.nextNode()) {
    words.selectNodeContents(walk.currentNode)
    lines.push(...[...words.getClientRects()].filter((r) => r.width > 0))
  }
  const work = [...name.parentElement.children].slice(1).map(at)
  return lines.some((r) => work.some((b) => b.right > r.right && b.left < r.right + 3 && b.top < r.bottom - 4 && b.bottom > r.top + 4)) && Math.max(0, Math.ceil(Math.max(...lines.map((r) => r.right)) - at(name).right))
}

/** Are all its columns where --name puts them? Rows with columns of their own would stay while the months and the line for today move. */
function followsName(lanes) {
  const now = undo.length
  put(lanes, '--name', '1px')
  const all = [...lanes.querySelectorAll(':scope > :not(.tb-now)')].every((row) => parseFloat(getComputedStyle(row).gridTemplateColumns) === 1)
  backTo(now)
  return all
}

/** A name with a word too long for its column ran on under the work. The column becomes as wide as that word, up to 40% of the lanes, and the same for all lanes in one place, so that their axes stay in line. */
function fitNames() {
  const free = [...root.querySelectorAll('tb-lanes')].filter((lanes) => seen(lanes) && !getComputedStyle(lanes).getPropertyValue('--name') && followsName(lanes))
  for (const place of new Set(free.map((lanes) => lanes.parentElement))) {
    const all = free.filter((lanes) => lanes.parentElement === place), names = all.flatMap((lanes) => [...lanes.querySelectorAll(':scope > :not(.tb-ticks, .tb-now) > :first-child')])
    const long = names.filter((el) => el.scrollWidth > el.clientWidth + 2).map((el) => el.scrollWidth + 8), hidden = long.length > 0
    if (!hidden) long.push(...names.map((el) => [el, touchesWork(el)]).filter(([, past]) => past !== false).map(([el, past]) => el.offsetWidth + past + 8))
    if (!long.length) continue
    const from = undo.length, spilled = spills(root), most = Math.min(...all.map((lanes) => lanes.clientWidth)) * 0.4
    const cells = all.flatMap((lanes) => [...lanes.querySelectorAll(':scope > :not(.tb-now) > :not(:first-child, .tb-fine)')])
    // How far each goes past its own edge or, where its words stand under or beside it, over the name of its lane.
    const past = () => [document.documentElement.scrollWidth, ...cells.map((el) => {
      if (el.matches('.tb-under')) return Math.max(0, el.firstElementChild.offsetHeight - 24) // one line under it is as good as in it
      if (!el.matches('.tb-short, .tb-mark')) return Math.max(0, el.scrollWidth - el.clientWidth)
      const name = el.parentElement.firstElementChild, words = at(el.querySelector(':scope > .tb-words'))
      const over = words.width && at(name).bottom > words.top ? Math.max(0, at(name).left + name.scrollWidth - words.left) : 0
      return over + (el.matches('.tb-mark') ? words.height : 0) // more lines than before are worse too
    })]
    const before = past(), tooHigh = outgrown(all)
    for (const lanes of all) put(lanes, '--name', `${Math.min(Math.max(...long), most)}px`)
    fitWords()
    // In a wider column a name breaks elsewhere and may come as near to the work again.
    const near = names.filter((name) => touchesWork(name) !== false)
    for (const name of near) put(name, 'padding-right', '8px')
    if (near.length) fitWords()
    // Not at the cost of the work, the months or what stands around the lanes. Only a name that is hidden may make a slide fuller.
    if (past().every((x, i) => x <= before[i] + 0.5) && !spilled().some((el) => !el.closest('tb-lanes')) && (hidden || !tooHigh().length)) continue
    backTo(from)
    fitWords()
  }
}

/** Drawn into the board itself, so that what someone holds can be pointed at: id="plan" holding a map gives #plan.map. */
function drawPics() {
  for (const el of root.querySelectorAll('[pic]')) {
    const count = el.getAttribute('count')
    el.querySelector(':scope > tb-say')?.after(document.createElement('br')) // the words of the picture go below, not on
    const { svg, problem: wrong } = drawPic(el.getAttribute('pic'), { sign: el.getAttribute('sign') ?? '', id: count == null ? el.id : '' })
    if (wrong) problem('pic', wrong)
    const drawn = svg && (count == null ? svg : many(svg, count))
    if (drawn) el.insertAdjacentHTML('afterbegin', el.parentElement.matches('tb-stairs') ? `<span class="tb-step">${drawn}</span>` : drawn)
  }
}

// ---------------------------------------------------------------- mermaid

/** Mermaid and the charts measure words before these are on the page, so their fonts must be there first. */
async function fontsFor(blocks) {
  const words = blocks.map((b) => b.textContent + [...b.attributes].map((a) => a.value).join('')).join('')
  const { fontFamily } = getComputedStyle(document.documentElement)
  if (words) await Promise.allSettled([400, 700].map((weight) => document.fonts.load(`${weight} 16px ${fontFamily}`, words)))
}

async function drawMermaid() {
  const blocks = [...root.querySelectorAll('pre.mermaid, div.mermaid')]
  if (!blocks.length) return
  const css = getComputedStyle(document.documentElement)
  const probe = document.body.appendChild(document.createElement('i'))
  const color = (name) => {
    probe.style.color = `var(${name})`
    return getComputedStyle(probe).color
  }
  window.mermaid.initialize({
    startOnLoad: false, securityLevel: 'strict', theme: 'base', fontFamily: css.fontFamily,
    flowchart: { useMaxWidth: false, padding: 14 }, sequence: { useMaxWidth: false }, er: { useMaxWidth: false }, state: { useMaxWidth: false }, class: { useMaxWidth: false },
    themeVariables: {
      fontSize: '16px', background: color('--paper'), primaryColor: color('--gray-bg'), primaryTextColor: color('--ink'), primaryBorderColor: color('--line'),
      secondaryColor: color('--blue-bg'), tertiaryColor: color('--ground'), lineColor: color('--line'), textColor: color('--ink'),
      noteBkgColor: color('--amber-bg'), noteTextColor: color('--ink'), noteBorderColor: color('--amber'), edgeLabelBackground: color('--paper'), clusterBkg: color('--ground'), clusterBorder: color('--edge'),
    },
  })
  probe.remove()
  await fontsFor(blocks) // not before `initialize`: until then Mermaid would start by itself when the page has loaded
  const draw = async (i, text) => {
    const holder = document.createElement('div')
    holder.className = 'mermaid'
    try {
      holder.innerHTML = (await window.mermaid.render(`tb-mermaid-${i}`, text)).svg
      sources.set(holder, decoded(text))
    } catch (e) {
      holder.className = 'tb-error'
      holder.textContent = `Mermaid: ${e.message}`
      document.getElementById(`dez-mermaid-${i}`)?.remove()
    }
    return holder
  }
  const keys = (holder) => [...objects(holder)].map(([key]) => key).join('\n')
  for (const [i, block] of blocks.entries()) {
    let holder = await draw(i, block.textContent)
    const breaks = block.querySelectorAll('br') // the page made elements of them, Mermaid reads the letters
    if (breaks.length) {
      for (const br of breaks) br.replaceWith('<br/>')
      const broken = await draw(i, block.textContent)
      // Some places in Mermaid take no <br/>, and some make a name of it: there the lines stay joined, or the drawing or the marks of old comments would be lost.
      if (broken.matches('.mermaid') && (holder.matches('.tb-error') || keys(broken) === keys(holder))) holder = broken
    }
    if (holder.matches('.tb-error')) problem('mermaid', `Mermaid block ${i + 1} does not parse: ${holder.textContent.replace('Mermaid: ', '')}`, 'error')
    block.replaceWith(holder)
    const svg = holder.querySelector('svg')
    if (!svg?.querySelector('.actor-line')) continue
    lowerNames(svg)
    talks.push({ i, holder, wide: svg, text: block.textContent, reads: [...svg.querySelectorAll('text')].map(wordsOf) })
  }
}

const talks = [] // the sequence diagrams: who says what to whom

const unwrapped = new WeakMap() // a text in narrow columns: what its key is made of, and how it reads

const UNSPACED = String.raw`[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}\p{sc=Thai}ー]` // scripts that break a line anywhere

/** The lines of a name that was cut where its letters ran out, such as one last letter by itself: cut between two words instead. Where the words do not fit, only one last letter is worth another cut, into lines of about one length. */
function evenLines(lines) {
  const pen = document.createElement('canvas').getContext('2d'), name = lines.join('')
  pen.font = `16px ${getComputedStyle(document.documentElement).fontFamily}`
  const length = (line) => pen.measureText(line.trim()).width, longest = (all) => Math.max(...all.map(length))
  const words = [...new Intl.Segmenter(undefined, { granularity: 'word' }).segment(name)].map((s) => s.segment)
  const letters = name.match(/(?:[\p{sc=Latin}\p{N}]+|[^])[\p{M}ーぁぃぅぇぉっゃゅょァィゥェォッャュョ、。）」]*/gu) // none of these begins a line
  for (const pieces of [...lines.at(-1)].length > 1 ? [words] : [words, letters]) {
    let even
    for (let most = longest(lines); ;) {
      const now = ['']
      for (const piece of pieces) length(now.at(-1) + piece) <= most ? now.push(now.pop() + piece) : now.push(piece)
      if (now.length > lines.length || longest(now) > most) break
      even = now
      most = longest(now) - 0.1
    }
    if (even) return even.map((line) => line.trim())
  }
  return lines
}

/** Gives the words that were wrapped the names they have in the wide drawing, so that a comment finds them at every width, and makes a word whole that was cut in two. False when the words are not the same. */
function mendWraps(svg, { wide, reads }) {
  const was = [...wide.querySelectorAll('text')], now = [...svg.querySelectorAll('text')]
  const lines = (text) => [...text.querySelectorAll('tspan[x]')], y = (line) => line.y.baseVal[0].value
  return was.length === now.length && now.every((text, i) => {
    const words = was[i].textContent, name = text.closest('.actor-top, .actor-bottom'), spans = lines(text), whole = [], runs = [] // the lines of a name between two spaces
    if (!spans.length) return text.textContent === words
    const breaks = new Set([0]) // where the wide drawing ends a line, and has lost the space there
    lines(was[i]).reduce((at, line) => (breaks.add(at + line.textContent.length), at + line.textContent.length), 0)
    let at = 0
    for (const { textContent: line } of spans) {
      const gap = words.slice(at).match(/^\s*/)[0].length, from = at += gap
      for (const c of line) {
        if (words.startsWith(c, at)) at += c.length
        else if (c !== ' ' || !breaks.has(at)) return false
      }
      // The name of a type may break between its words, and some scripts break anywhere.
      const around = words.slice(Math.max(0, from - 1)), anywhere = new RegExp(`^.?${UNSPACED}`, 'u').test(around)
      const cut = !gap && !breaks.has(from) && /^[\p{L}\p{N}]{2}/u.test(around) && !anywhere && !/^\p{Ll}\p{Lu}/u.test(around)
      // One last letter or bracket does not get a line of its own either. In the box of a name there is no room for it.
      const back = cut ? line.match(/^\S+/)[0] : !gap && whole.length && !name && at === words.length && [...line].length === 1 ? line : ''
      if (back) whole[whole.length - 1] += back
      if (back === line) continue
      if (name && anywhere && whole.length && !gap && !breaks.has(from)) runs.at(-1).push(whole.length)
      else runs.push([whole.length])
      whole.push(line.slice(back.length).trim())
    }
    if (words.slice(at).trim()) return false
    for (const run of runs.reverse()) if (run.length > 1) whole.splice(run[0], run.length, ...evenLines(run.map((n) => whole[n])))
    unwrapped.set(text, { key: words, reads: reads[i] })
    // Names stand in the middle of their box, messages on their arrow, conditions under the edge of their frame.
    const gone = spans.length - whole.length, down = gone && (y(spans[1]) - y(spans[0])) * (name ? gone / 2 : text.matches('.messageText') ? gone : 0)
    for (const line of spans.splice(whole.length)) line.remove()
    spans.forEach((line, n) => {
      if (line.textContent !== whole[n]) line.textContent = whole[n]
      if (down) line.setAttribute('y', y(line) + down)
    })
    return true
  })
}

/** A name of several lines under its picture starts where a name of one line does, not in the picture. Its lifeline starts below it. Where something stands in its way, the whole first row moves up instead. */
function lowerNames(svg) {
  const view = svg.viewBox.baseVal, bottom = (r) => r.y + r.height
  const tops = [...svg.querySelectorAll('.actor-top')].map((who) => [who, who.getBBox()]), end = Math.min(...tops.map(([, r]) => bottom(r)))
  const row = tops.filter(([, r]) => r.y < end).map(([who]) => who) // the others join later, in the middle of the talk
  const things = [...svg.querySelectorAll(':is(.participants, .rects, .activations, .fragments, .notes, .messages) :not(g, tspan, .participants text, .actor-line)')].map((el) => el.getBBox())
  let low = -Infinity, lift = 0
  for (const text of svg.querySelectorAll('text.actor')) {
    const lines = [...text.querySelectorAll('tspan[x]')], words = text.getBBox(), picture = bottom(text.previousElementSibling.getBBox())
    if (lines.length < 2 || words.y + words.height / 2 < picture) continue // it stands in its box
    const y = (line) => line.y.baseVal[0].value, line = text.closest('.participant').querySelector('.actor-line')
    const under = things.filter((r) => r.x < words.x + words.width && r.x + r.width > words.x && r.y > picture).map((r) => r.y)
    const room = Math.min(...under) - 4 - bottom(words), first = row.includes(text.parentNode)
    let down = (y(lines.at(-1)) - y(lines[0])) / 2
    if (first) lift = Math.max(lift, down - room)
    else down = Math.max(0, Math.min(down, room))
    for (const line of lines) line.setAttribute('y', y(line) + down)
    if (text.closest('.actor-bottom')) low = Math.max(low, bottom(words) + down)
    else line.setAttribute('y1', Math.min(bottom(words) + down + 2, line.y2.baseVal.value))
  }
  if (low === -Infinity) return
  for (const el of [...row, ...svg.querySelectorAll('.boxes text, .sequenceTitle')]) el.setAttribute('transform', `translate(0 ${-lift})`)
  for (const who of row) who.closest('.participant').querySelector('.actor-line').y1.baseVal.value -= lift
  for (const { y, height } of svg.querySelectorAll('.boxes rect')) {
    height.baseVal.value = Math.max(height.baseVal.value, low + 4 - y.baseVal.value) + lift
    y.baseVal.value -= lift
  }
  view.height = Math.max(view.height, low + 6 - view.y) + lift
  view.y -= lift
  svg.removeAttribute('height') // it follows from the width
}

/** The box around some participants reaches into the one beside it when the columns are narrow. It gives up its margin, as far as its title lets it. */
function trimBoxes(svg) {
  for (const [frame, title] of [...svg.querySelectorAll('.boxes .box')].map((g) => g.children)) {
    const { x, width } = frame, by = Math.max(0, Math.min(11, (width.baseVal.value - (title?.getBBox().width ?? 0)) / 2 - 3))
    x.baseVal.value += by
    width.baseVal.value -= 2 * by
  }
}

/** Whether the words have room: names and notes in their box, the others outside of the boxes. These step aside for the edge of the drawing and the corner of their frame. */
function roomy(svg) {
  const all = (q) => [...svg.querySelectorAll(q)].map((el) => [el.getBBox(), el]), { x, width } = svg.viewBox.baseVal
  const meet = (a, b) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height - 2 && a.y + a.height > b.y + 2
  const corners = all('.labelBox')
  for (const [t, text] of all('.messageText, .loopText, .sectionTitle')) {
    const corner = corners.find(([c]) => meet(t, c))?.[0]
    const by = corner ? corner.x + corner.width - t.x : Math.max(0, x - t.x) - Math.max(0, t.x + t.width - x - width)
    if (by) for (const line of text.querySelectorAll('tspan[x]')) line.setAttribute('x', line.x.baseVal[0].value + by)
  }
  const boxes = all('rect.actor, rect.note').map(([b]) => b)
  return all('text.actor, .noteText').every(([t]) => boxes.every((b) => !meet(t, b) || (t.x >= b.x && t.x + t.width <= b.x + b.width))) &&
    all('.messageText, .loopText, .sectionTitle').every(([t]) => t.x >= x - 1 && t.x + t.width <= x + width + 1 && !boxes.some((b) => meet(t, b)))
}

/** The same talk in narrower columns, its words wrapped. Nothing when that does not fit either. */
async function narrowed(talk, room, stale) {
  const { i, wide, text } = talk
  const count = wide.querySelectorAll('.actor-line').length
  const units = room / Math.min(1, Math.max(0.75, room / count / 110)) // few columns keep the full size of the letters
  const id = `tb-mermaid-${i}n`
  // A long name made of several words may break between them. Settings and colours are not names.
  const breakable = text.replace(/^\s*---\s*$[^]*?^\s*---\s*$|%%\{[^]*?\}%%|^\s*(?:sequenceDiagram|(?:rect|box)\s+\S+)|(\p{L}{10,})/gmu, (all, word) => word?.replace(/\p{Ll}(?=\p{Lu})/gu, '$&\u200b') ?? all)
  let width = units / count - 6
  for (let tries = 0; tries < 3 && width > 40 && !stale(); tries++) {
    const sequence = { useMaxWidth: false, wrap: true, width, actorMargin: 6, diagramMarginX: 4, wrapPadding: 4, labelBoxWidth: 0, boxMargin: 6, noteMargin: 6 }
    const holder = document.createElement('div')
    try {
      holder.innerHTML = (await window.mermaid.render(id, `${breakable}\n%%{init: ${JSON.stringify({ sequence })}}%%`)).svg.replaceAll(id, `tb-mermaid-${i}`).replace(/\u200b|%E2%80%8B/g, '')
    } catch {
      return document.getElementById(`d${id}`)?.remove()
    }
    const svg = holder.querySelector('svg'), over = svg.viewBox.baseVal.width - units
    if (over <= 1) return mendWraps(svg, talk) ? svg : undefined
    width -= over / count
  }
}

/** A talk wider than its place gets narrower columns there, before it has to scroll sideways. Says whether a drawing was replaced. */
async function fitTalks() {
  let replaced = false
  for (const talk of talks) {
    const { holder, wide } = talk, shown = holder.firstElementChild
    holder.replaceChildren(wide)
    const room = holder.clientWidth, fits = holder.scrollWidth <= room + 1
    holder.replaceChildren(shown)
    if (!room || room === talk.room) continue // a frame can open before it has a size
    talk.room = room
    const stale = () => talk.room !== room
    const narrow = fits ? undefined : await narrowed(talk, room, stale)
    if (stale()) continue
    holder.replaceChildren(wide)
    if (narrow) {
      const spilled = spills(root, true)
      readable(narrow)
      holder.replaceChildren(narrow)
      const fit = roomy(narrow)
      lowerNames(narrow)
      trimBoxes(narrow)
      if (!fit || spilled().length) holder.replaceChildren(wide) // it is also higher, and a slide or a height that was written has no room
    }
    const svg = holder.firstElementChild
    replaced ||= svg !== shown
    clearWords(svg)
  }
  return replaced
}

const cleared = new WeakSet() // the words that lines stop at

/** Lifelines and the edges of frames stop where they would run through words. */
function clearWords(svg) {
  if (svg.querySelector('mask')) return
  const lines = [...svg.querySelectorAll('.actor-line, .loopLine')], boxes = lines.map((line) => line.getBBox()), { x, y, width, height } = svg.viewBox.baseVal
  const crossed = [...svg.querySelectorAll('.messageText, .loopText, .sectionTitle')].map((text) => [text, text.getBBox()])
    .filter(([, t]) => boxes.some((l) => l.x < t.x + t.width - 1 && l.x + l.width > t.x + 1 && l.y < t.y + t.height - 4 && l.y + l.height > t.y + 4))
  if (!crossed.length) return
  const rect = (fill, ...at) => `<rect fill="${fill}" x="${at[0]}" y="${at[1]}" width="${at[2]}" height="${at[3]}"/>`
  svg.insertAdjacentHTML('beforeend', `<mask id="${svg.id}-words" maskUnits="userSpaceOnUse" x="${x}" y="${y}" width="${width}" height="${height}">${rect('#fff', x, y, width, height)}${crossed.map(([, t]) => rect('#000', t.x - 3, t.y, t.width + 6, t.height)).join('')}</mask>`)
  for (const line of lines) line.setAttribute('mask', `url(#${svg.id}-words)`)
  for (const [text] of crossed) cleared.add(text)
}

// ---------------------------------------------------------------- charts

function drawCharts(scope, first) {
  for (const el of scope.querySelectorAll('tb-chart')) {
    try {
      for (const message of drawChart(el) ?? []) if (first) problem('chart', `Chart "${labelOf(el)}": ${message}`)
    } catch (e) {
      el.querySelector(':scope > .tb-plot').textContent = `Chart: ${e.message}`
      el.querySelector(':scope > .tb-plot').classList.add('tb-error')
      if (first) problem('chart', `Chart "${labelOf(el)}": ${e.message}`, 'error')
    }
  }
}

const kind = (chart) => `${chart.id || chart.getAttribute('title')} as ${chart.getAttribute('type')}`
/** What each mark of the charts said before: the old charts are drawn once more, out of sight. */
function marksBefore() {
  const old = root.appendChild(document.createElement('div'))
  old.style.cssText = 'position: absolute; visibility: hidden; width: 600px'
  old.append(...new DOMParser().parseFromString(data.prev, 'text/html').querySelectorAll('tb-chart'))
  drawCharts(old, false)
  const map = new Map([...objects(old)].flatMap(([key, el]) => [[key, el.getAttribute('aria-label')], ...(el.matches('tb-chart') ? [[kind(el), true]] : [])]))
  old.remove()
  return map
}

/** Drawings shrink to fit, but not below 75% of their size: past that they scroll sideways. */
function keepReadable() {
  for (const svg of root.querySelectorAll('svg')) {
    if (svg.parentElement.closest(`svg, ${SOLID}`)) continue
    const { width = 0 } = svg.viewBox?.baseVal ?? {}
    if (width < 300) continue
    if (!svg.closest('.mermaid')) {
      const holder = document.createElement('div')
      holder.className = 'tb-scroll'
      svg.replaceWith(holder)
      holder.append(svg)
    }
    readable(svg)
  }
}

function readable(svg) {
  const { width } = svg.viewBox.baseVal
  svg.removeAttribute('height')
  svg.style.cssText += `; width: ${width}px; height: auto; max-width: max(100%, ${width * 0.75}px)`
}

// ---------------------------------------------------------------- arrows

const box = (el, r = el.getBoundingClientRect()) => {
  const o = root.getBoundingClientRect()
  return { x: r.x - o.x, y: r.y - o.y, w: r.width, h: r.height, el }
}
/** A heading is as wide as its row; only its words are in the way of an arrow. */
const wordsBox = (el) => {
  const range = document.createRange()
  range.selectNodeContents(el)
  return box(el, range.getBoundingClientRect())
}
const find = (id) => document.getElementById(id) ?? [...root.querySelectorAll('.mermaid g.node')].find((n) => mermaidName(n) === id)

/** Arrows go to the picture itself and keep off the words under it or beside it. */
function ends(el) {
  const all = box(el), pic = el.matches('div:not(.box, .db, .person, .note, .group)') && el.querySelector(':scope > .tb-pic, :scope > .tb-count')
  if (!pic) return { at: all, words: [] }
  // A picture may be drawn in only a part of its square.
  const drawn = box(pic, (pic.querySelector(':scope > g') ?? pic).getBoundingClientRect()), whole = box(pic)
  const top = Math.max(whole.y, drawn.y - 3), at = { ...whole, y: top, h: Math.min(whole.y + whole.h, drawn.y + drawn.h + 3) - top }, right = at.x + at.w + 8, under = whole.y + whole.h + 2
  return { at, words: [{ ...all, x: right, w: getComputedStyle(pic).display === 'block' && getComputedStyle(pic).float === 'none' ? 0 : all.x + all.w - right }, { ...all, y: under, h: all.y + all.h - under }].filter((r) => r.w > 4 && r.h > 4) }
}

/** What stands at an arrow: the thing it carries, and its words. */
const labelHtml = (link) => (link.hasAttribute('carry') ? drawPic(link.getAttribute('carry')).svg ?? '' : '') + (clean(link.innerHTML) && link.innerHTML)

function labelWidth(link) {
  const label = root.appendChild(document.createElement('div'))
  label.className = 'tb-label'
  label.innerHTML = labelHtml(link)
  const { offsetWidth } = label
  label.remove()
  return offsetWidth
}

/** The name of a draft stands above its slide; one of two lines needs more room, or it covers the end of the slide before. */
function makeRoomForNames() {
  for (const slide of root.querySelectorAll('tb-slide[name]')) {
    const high = parseFloat(getComputedStyle(slide, '::before').height)
    if (high > 40) put(slide, 'margin-top', `${high + 28}px`)
  }
}

/** Widens the gaps of a row until the labels of its arrows fit between the boxes, and what happens on the way can be seen. */
function makeRoom() {
  for (const link of root.querySelectorAll('tb-link:is([does], [flow], [carry])')) {
    const [a, b] = [find(link.getAttribute('from')), find(link.getAttribute('to'))]
    let around = a?.closest('.row, .col')
    while (around && !around.contains(b)) around = around.parentElement.closest('.row, .col')
    if (!around || [...around.children].some((c) => c.contains(a) && c.contains(b))) continue
    const css = getComputedStyle(around)
    const [wide, high] = link.hasAttribute('does') ? [120, 88] : [88, 84]
    // A gap in CSS may be "normal".
    if (!(parseFloat(css.columnGap) >= wide)) put(around, 'column-gap', `${wide}px`)
    if (!(parseFloat(css.rowGap) >= high)) put(around, 'row-gap', `${high}px`)
  }
  for (const link of root.querySelectorAll('tb-link')) {
    const [a, b] = [find(link.getAttribute('from')), find(link.getAttribute('to'))]
    let row = a?.closest('.row')
    while (row && !row.contains(b)) row = row.parentElement.closest('.row')
    if (!row || !labelHtml(link) || [...row.children].some((c) => c.contains(a) && c.contains(b))) continue
    const need = labelWidth(link) + 44
    if (need > parseFloat(getComputedStyle(row).columnGap)) put(row, 'column-gap', `${need}px`)
  }
}

// ---------------------------------------------------------------- what would break is settled; everything else stays as it was written

const at = (el) => el.getBoundingClientRect()
const seen = (el) => at(el).width > 1 && at(el).height > 1
const PARTS = '.box, .db, .person, .group, .note'

/** The things of a row that are joined by an arrow, though one of them dropped to the next line: [from, to]. */
function brokenPair(row) {
  const css = getComputedStyle(row)
  if (css.display !== 'flex' || css.flexDirection !== 'row') return
  const kids = [...row.children].filter(seen), of = (id) => kids.find((k) => k.contains(find(id)))
  const below = (a, b) => at(b).top >= at(a).bottom
  return [...root.querySelectorAll('tb-link')].map((l) => [of(l.getAttribute('from')), of(l.getAttribute('to'))]).find(([a, b]) => a && b && (below(a, b) || below(b, a)))
}

/** What is written one after the other with little or nothing between: [first, second], and the part of each that is seen to touch. */
function touching() {
  const found = []
  // These have no distance of their own to what stands over and under them. Where one was written, or there is none inside either, that was meant.
  const isBare = (el) => el.matches('.group > .row, .col') && !el.style.marginTop && !el.style.marginBottom && parseFloat(getComputedStyle(el).rowGap) > 0
  // Such a row is not seen itself: the boxes in it are.
  const parts = (el) => (el.matches(PARTS) ? [el] : [...el.children].flatMap((k) => (k.matches(PARTS) ? [k] : k.matches('.row, .col, .grid') ? parts(k) : [])).filter(seen))
  const near = ([x, y]) => at(y).top - at(x).bottom > -1 && at(y).top - at(x).bottom < 8
  for (const a of root.querySelectorAll(`${PARTS}, .group > .row, .col`)) {
    let b = a.nextElementSibling
    while (b?.matches('tb-link, style')) b = b.nextElementSibling
    if (!b || !seen(a) || !seen(b) || getComputedStyle(a.parentElement).display !== 'block') continue
    if ([a, b].some((el) => /absolute|fixed/.test(getComputedStyle(el).position))) continue
    const whole = a.matches(PARTS) && (b.matches(PARTS) || a.matches('.note')) && near([a, b])
    if (!whole && ![a, b].every((el) => el.matches(PARTS) || isBare(el))) continue
    const pair = parts(a).flatMap((x) => parts(b).map((y) => [x, y])).find(near) ?? (whole && [a, b])
    if (pair) found.push([a, b, ...pair])
  }
  return found
}

const undo = [] // what settle() and fitNames() wrote, so that another width starts from the board as it was written
function put(el, name, value) {
  undo.push([el, name, el.style.getPropertyValue(name), el.style.getPropertyPriority(name)])
  el.style.setProperty(name, value)
}
function backTo(length) {
  while (undo.length > length) (([el, ...was]) => el.style.setProperty(...was))(undo.pop())
}

/** What was written, not what came out of it: in every browser that can only be read while the thing has no box of its own. */
const written = (el, ...names) => {
  const now = undo.length
  put(el, 'display', 'contents')
  const css = getComputedStyle(el), values = names.map((name) => css[name])
  backTo(now)
  return values
}
/** Not those with columns of their own: there the arrangement is on purpose. */
const isFree = (cast) => written(cast, 'gridTemplateColumns')[0].includes('auto-fit')
/** With room for two (96 + 16 + 96) one column is on purpose as well. */
const stackedCasts = () => [...root.querySelectorAll('.cast')].filter((cast) => {
  const kids = [...cast.children].filter(seen)
  return kids.length > 1 && cast.clientWidth < 208 && kids.every((k, i) => !i || at(k).top >= at(kids[i - 1]).bottom) && isFree(cast)
})

/** How narrow a thing can be: its longest word stays whole, though one too long for any line may break, and a chart, which is drawn later, can still be read. */
function narrowest(el) {
  const now = undo.length
  for (const part of [el, ...el.querySelectorAll(PARTS)]) put(part, 'overflow-wrap', 'normal')
  for (const chart of el.querySelectorAll('tb-chart')) put(chart, 'min-width', '280px')
  // The row it is in must not squeeze it while it is measured.
  for (const [name, value] of [['width', 'min-content'], ['flex-grow', '0'], ['flex-shrink', '0'], ['flex-basis', 'auto']]) put(el, name, value)
  const { offsetWidth } = el
  backTo(now)
  return offsetWidth
}

/** Tells what in the row, such as a part with a height of its own, holds more than it can since this was asked; with `deeper`, also what did before and is now further past its height. */
function spills(row, deeper) {
  const past = (el) => el.scrollHeight - el.clientHeight
  const list = () => [...row.querySelectorAll(':not(svg, svg *)')].filter((el) => el.clientHeight && (past(el) > 2 || el.scrollWidth > el.clientWidth + 2))
  const had = new Map(list().map((el) => [el, past(el)]))
  return () => list().filter((el) => !had.has(el) || (deeper && past(el) > had.get(el) + 2))
}

const isPainted = (css) => !/^(transparent|rgba\(.*, 0\))$/.test(css.backgroundColor) || css.backgroundImage !== 'none'

/** What is only a colour or an outline, a lamp or a bar, and so has no words that would keep it wide. */
const isShape = (el) => {
  if (el.childElementCount || clean(el.textContent) || el.matches('.tb-icon, br, hr, img, input, iframe, canvas, video, tb-link, style, script')) return false
  const css = getComputedStyle(el)
  return isPainted(css) || !!(parseFloat(css.borderTopWidth) && parseFloat(css.borderLeftWidth))
}
/** Its width was written, as a length or as nothing at all, so that it is as narrow as it should be. */
const isSized = (el) => {
  const [width, basis, grow] = written(el, 'width', 'flexBasis', 'flexGrow'), row = getComputedStyle(el.parentElement)
  const inRow = /flex$/.test(row.display) && row.flexDirection.startsWith('row'), size = inRow && basis !== 'auto' ? basis : width
  return (/^[\d.]+px$/.test(size) || parseFloat(size) === 0) && !(inRow && grow !== '0')
}
/** It is narrow because a flex box made its place as narrow as the words in it, not because a table, columns or a width that was written did. */
const isSqueezed = (el) => {
  let squeezed = false
  // 280px is what a chart can be read at.
  for (let place = el; place !== root && place.offsetWidth < 280; place = place.parentElement) {
    if (place.matches('td, th') || isSized(place)) return false
    const row = place.parentElement
    // One that fills the row, but for its margins, is only as narrow as the row is.
    if (/flex$/.test(getComputedStyle(row).display) && row.clientWidth - place.offsetWidth > 60) squeezed = true
  }
  return squeezed
}
const HTML = ':not(svg, svg *, .mermaid *, .tb-plot *, .tb-head *)'

/** A thing in a flex box can be as narrow as its words, and a chart or a shape has none. Where one vanished, its place gets the width it would have anywhere else; one that shows, however small, stays as it is. */
function openUp() {
  const drawn = [...root.querySelectorAll(HTML)].filter((el) => el.matches('tb-chart') || isShape(el))
  // Its own drawing, from another width, must not hold a chart open.
  const lost = (some) => {
    const now = undo.length
    for (const chart of some) if (chart.matches('tb-chart')) for (const part of chart.children) put(part, 'display', 'none')
    const found = some.filter((el) => el.offsetWidth < (el.matches('tb-chart') ? 40 : 1))
    backTo(now)
    return new Set(found)
  }
  const all = lost(drawn), rows = new Set()
  if (!all.size) return
  for (const el of all) {
    for (let place = el; place !== root; place = place.parentElement) {
      if ((place !== el || el.matches('tb-chart')) && /flex$/.test(getComputedStyle(place.parentElement).display)) rows.add(place.parentElement)
    }
  }
  const name = (el) => (el.matches('tb-chart') ? 'tb-chart' : `${el.localName} ${el.className || el.style.cssText}`)
  const from = undo.length, spilled = spills(root)
  const openAll = (careful) => {
    const gone = new Set(all)
    for (const row of rows) {
      const upright = getComputedStyle(row).flexDirection.startsWith('column')
      const places = [...row.children].flatMap((place) => {
        const inside = drawn.filter((el) => place.contains(el) && (place !== el || el.matches('tb-chart')))
        if (!inside.length) return []
        const css = getComputedStyle(place), [width, left, right] = written(place, 'width', 'marginLeft', 'marginRight')
        if (width !== 'auto' || /absolute|fixed/.test(css.position) || (!upright && (css.flexGrow !== '0' || css.flexBasis !== 'auto'))) return []
        return [{ place, left, right, wide: place.offsetWidth, kinds: new Map(inside.map((el) => [el, `${name(place)} > ${name(el)}`])) }]
      })
      const empty = places.flatMap((p) => [...p.kinds.keys()]).filter((el) => gone.has(el))
      if (!empty.length) continue
      const now = undo.length
      /** Opens these places, and tells what shows by that. A bar at 0% stays as it is, and what has no height is not seen anyway. */
      const open = (some, least) => {
        for (const { place, left, right } of some) {
          if (upright) put(place, 'width', `calc(100% - ${[left, right].map((m) => (m === 'auto' ? '0px' : m)).join(' - ')})`)
          else for (const [key, value] of [['flex-grow', '1'], ['flex-basis', '0px'], ['min-width', `min(100%, ${least}px)`]]) put(place, key, value)
        }
        const still = lost(empty)
        return empty.filter((el) => !still.has(el) && (el.matches('tb-chart') || at(el).height >= 1))
      }
      const back = open(places.filter((p) => empty.some((el) => p.kinds.has(el))), 0)
      backTo(now)
      // Its likes in the same row go with it, or they would come out uneven.
      if (!back.length) continue
      const wider = row.scrollWidth > row.clientWidth + 2, kinds = new Set(places.flatMap((p) => back.map((el) => p.kinds.get(el)).filter(Boolean)))
      const likes = places.filter((p) => [...p.kinds.values()].some((kind) => kinds.has(kind))), widest = Math.max(...likes.map((p) => p.wide))
      for (const least of !upright && back.some((el) => el.matches('tb-chart')) ? [Math.max(widest, 280), widest] : [widest]) {
        const shown = open(likes, least)
        if (shown.length && (wider || row.scrollWidth <= row.clientWidth + 2) && !(careful && spilled().length)) {
          for (const el of shown) gone.delete(el)
          break
        }
        backTo(now)
      }
    }
  }
  // Looking for what spills takes long on a big board: once for all of them, and row by row only if something does.
  openAll(false)
  if (undo.length > from && spilled().length) {
    backTo(from)
    openAll(true)
  }
}

/** Where people in a part of a row came out in one column, all the people in that row get as much of it as it can spare. */
function spreadCasts() {
  for (const row of root.querySelectorAll('.row')) {
    const stacked = () => stackedCasts().some((c) => row.contains(c))
    if (!stacked()) continue
    const casts = [...row.querySelectorAll('.cast')].filter(isFree), kids = [...row.children].filter(seen), parts = kids.filter((k) => casts.some((c) => k.contains(c)))
    const lines = () => kids.filter((k, i) => i && at(k).left < at(kids[i - 1]).right - 1).length, had = lines(), spilled = spills(row)
    // In a row that cannot wrap, as on a slide, the others would pay with their words.
    const others = kids.filter((k) => !parts.includes(k)).map((k) => [k, Math.min(k.offsetWidth, narrowest(k))])
    for (let most = 5, from = undo.length; most > 1; most--) {
      for (const part of parts) {
        const count = Math.min(most, Math.max(...casts.filter((c) => part.contains(c)).map((c) => c.children.length)))
        put(part, 'min-width', `min(100%, ${count * 112 + 40}px)`)
      }
      if (!stacked() && lines() <= had && row.scrollWidth <= row.clientWidth + 1 && others.every(([k, least]) => k.offsetWidth >= least) && !spilled().length) break
      backTo(from)
    }
  }
}

/** A row that broke between things joined by an arrow becomes one line: gaps as wide as their own arrow needs, narrower words, then smaller pictures. */
function keepInLine() {
  for (const row of root.querySelectorAll('.row')) {
    if (!brokenPair(row)) continue
    const from = undo.length, kids = [...row.children].filter(seen), natural = kids.map((k) => k.offsetWidth), tall = row.offsetHeight
    // Words can be narrower; a drawing, or parts that stand beside each other, cannot.
    const firm = 'tb-chart, tb-lanes, tb-stairs, tb-zoom, tb-brace, .row, .grid, .tb-scroll, .mermaid, img', fixed = kids.map((k) => k.matches(firm) || k.querySelector(firm))
    const links = [...root.querySelectorAll('tb-link')].map((l) => {
      const [a, b] = ['from', 'to'].map((end) => kids.findIndex((k) => k.contains(find(l.getAttribute(end)))))
      return { a: Math.min(a, b), b: Math.max(a, b), need: Math.max(labelHtml(l) ? labelWidth(l) + 44 : 0, l.hasAttribute('does') ? 120 : l.matches('[flow], [carry]') ? 88 : 48) }
    })
    const gaps = kids.map((_, i) => Math.max(24, ...links.filter((l) => l.a === i - 1 && l.b === i).map((l) => l.need)))
    const inside = () => stackedCasts().length + [...row.querySelectorAll('.row')].filter(brokenPair).length, had = inside(), spilled = spills(row)
    for (const [pic, least] of [[0, 150], [110, 130], [88, 110]]) {
      if (pic && !(parseFloat(getComputedStyle(row).getPropertyValue('--pic')) <= pic)) put(row, '--pic', `${pic}px`)
      put(row, 'flex-wrap', 'nowrap')
      put(row, 'column-gap', '0px')
      for (const [i, kid] of kids.entries()) {
        if (i) put(kid, 'margin-left', `${gaps[i]}px`)
        const word = narrowest(kid)
        put(kid, 'min-width', `${fixed[i] ? Math.max(natural[i], word) : Math.min(natural[i], Math.max(word, least))}px`)
        put(kid, 'flex-shrink', '1')
        put(kid, 'word-break', 'auto-phrase')
        put(kid, 'text-wrap', 'balance')
      }
      if (row.scrollWidth <= row.clientWidth + 1 && row.offsetHeight <= tall && kids.every((k) => k.scrollWidth <= k.clientWidth + 2) && inside() <= had && !spilled().length) break
      backTo(from)
    }
  }
}

/** On a phone words stand beside their picture. In a place as narrow as the words alone they broke, or ran on under it. */
function widenPics() {
  for (const el of root.querySelectorAll(':is(.row, .col) > [pic]')) {
    const now = undo.length, tall = el.offsetHeight
    put(el, 'align-self', 'stretch')
    if (el.offsetHeight >= tall) backTo(now)
  }
}

/** The words around a picture at the left, block by block: where the first line starts and the middle of the last one, from the picture, and whether a line starts left of the place beside it. */
function wordsAround(pic) {
  const { right, top, bottom } = at(pic), walker = document.createTreeWalker(pic.parentElement, NodeFilter.SHOW_TEXT), range = document.createRange(), runs = []
  let block
  for (let node; (node = walker.nextNode()); ) {
    if (!clean(node.data) || node.parentElement.closest('svg')) continue
    let own = node.parentElement
    while (/^(inline|contents)/.test(getComputedStyle(own).display)) own = own.parentElement
    if (own !== block) runs.push({ under: false, more: -Infinity })
    block = own
    range.selectNodeContents(node)
    const run = runs.at(-1)
    for (const r of range.getClientRects()) {
      if (r.width < 1) continue
      run.x ??= r.left - right
      run.y ??= r.top - top
      run.under ||= r.left < right - 1
      run.more = Math.max(run.more, Math.ceil((r.top + r.bottom) / 2 - bottom)) // letters can be taller than their line, and reach into the next
    }
  }
  return runs
}

/** On a phone a picture floats at the left of its words. A sentence that begins beside it ends there too, instead of going on under it. */
function keepBeside() {
  let split = [...root.querySelectorAll(':is(.row, .col) > [pic] > .tb-pic')].flatMap((pic) => {
    const host = pic.parentElement
    // In a narrow place a few letters would stand on each line.
    if (getComputedStyle(pic).float !== 'left' || at(host).right - at(pic).right < 90) return []
    const runs = wordsAround(pic), which = runs.findIndex((run) => run.under && run.x >= -1)
    return which < 0 ? [] : [{ pic, host, which, was: runs[which] }]
  })
  if (!split.length) return
  // All at once, as each look at the whole board takes long on a big one.
  const from = undo.length, spilled = spills(root, true)
  for (const { pic, host } of split) {
    put(host, 'overflow-wrap', 'normal') // a word too long for the place beside the picture goes under it, not in two
    put(pic, '--beside', '9999px') // no end to the picture, to see where the sentence ends beside it
  }
  split = split.filter((s) => {
    const { x, y, under, more } = wordsAround(s.pic)[s.which]
    s.more = more
    // One that moved began under the picture. More than six lines read better at the full width.
    return !under && Math.abs(x - s.was.x) < 1 && Math.abs(y - s.was.y) < 1 && more > 0 && more <= 134
  })
  backTo(from)
  while (split.length) {
    for (const { pic, more } of split) put(pic, '--beside', `${more}px`)
    const full = spilled() // a height that was written has no room
    const good = split.filter(({ pic, host, which }) => !wordsAround(pic)[which].under && !full.some((el) => el.contains(host) || host.contains(el)))
    if (good.length === split.length && !full.length) return
    backTo(from)
    split = good.length < split.length ? good : []
  }
}

function settle() {
  backTo(0)
  makeRoomForNames()
  makeRoom()
  openUp()
  if (document.documentElement.clientWidth > 640) { // on a phone rows stack on purpose
    spreadCasts()
    keepInLine()
  } else {
    widenPics()
    keepBeside()
  }
  // A distance that was written, however small, was meant. On a slide it would push out what stands below.
  const pairs = touching().filter(([a, b]) => !a.closest('tb-slide') && !parseFloat(getComputedStyle(a).marginBottom) && !parseFloat(getComputedStyle(b).marginTop))
  if (!pairs.length) return
  const from = undo.length, spilled = spills(root)
  const apart = (some) => {
    for (const [a, b] of some) {
      if (getComputedStyle(b).display === 'inline') put(a, 'margin-bottom', '24px')
      else put(b, 'margin-top', '24px')
    }
  }
  apart(pairs)
  const full = spilled()
  if (!full.length) return
  // A height that was written has no room for it.
  backTo(from)
  apart(pairs.filter(([a]) => !full.some((el) => el.contains(a))))
}

// ---------------------------------------------------------------- the arrows themselves

let wired = [] // the points of every arrow, for the checks

function drawLinks(first) {
  root.querySelector('#tb-lines')?.remove()
  root.querySelectorAll('.tb-label').forEach((el) => el.remove())
  const links = [...root.querySelectorAll('tb-link')]
  if (!links.length) return
  const layer = root.appendChild(document.createElementNS(NS, 'svg'))
  layer.id = 'tb-lines'
  layer.setAttribute('width', root.clientWidth)
  layer.setAttribute('height', root.scrollHeight)
  const solids = [...root.querySelectorAll(`${SOLID}, h1, h2, h3, p, li, table, .tb-scroll, div.mermaid`)].filter((el) => !el.parentElement.closest(`${SOLID}, li, table`)).map((el) => (el.matches('h1, h2, h3, p') ? wordsBox(el) : box(el)))
  const wires = [], labels = [], todo = [], named = []
  for (const link of links) {
    const [from, to] = [link.getAttribute('from'), link.getAttribute('to')]
    const [a, b] = [find(from), find(to)]
    if (!a || !b) {
      if (first) problem('link', `Arrow ${from} → ${to}: there is no object with id "${a ? to : from}"`, 'error')
      continue
    }
    const [{ at: A, words }, { at: B, words: more }] = [ends(a), ends(b)]
    todo.push({ link, a, b, A, B, words: [...words, ...more], far: Math.hypot(A.x + A.w / 2 - B.x - B.w / 2, A.y + A.h / 2 - B.y - B.h / 2) })
  }
  for (const { link, a, b, A, B, words } of todo.sort((p, q) => p.far - q.far)) {
    const [from, to] = [link.getAttribute('from'), link.getAttribute('to')]
    const walls = solids.filter(({ el }) => !el.contains(a) && !el.contains(b) && !a.contains(el) && !b.contains(el))
    const name = link.id || `${from}>${to}`
    const does = link.getAttribute('does') ?? undefined, flow = link.hasAttribute('flow') ? Number(link.getAttribute('flow')) : 1
    if (first && does !== undefined && !Object.hasOwn(DOES, does)) problem('link', `Arrow ${name}: does="${does}" is not known. Use ${Object.keys(DOES).join(' ')}`)
    if (first && !FLOW[flow - 1]) problem('link', `Arrow ${name}: flow goes from 1 to ${FLOW.length}`)
    if (first && link.hasAttribute('carry')) (({ problem: wrong }) => wrong && problem('pic', wrong))(drawPic(link.getAttribute('carry')))
    const how = { does: Object.hasOwn(DOES, does ?? '') ? does : undefined, flow: FLOW[flow - 1] ? flow : 1, both: link.hasAttribute('both') }
    const runsAcross = (pts, walls) => walls.filter((w) => pts.slice(1).some((p, i) => cutsBox([pts[i], p], w, -2)))
    let pts = route(A, B, [...words, ...walls], wires, root.clientWidth, reachOf(how))
    // Straight to the words, as between pictures under each other, is better than around them.
    const across = pts && runsAcross(pts, [...words, ...walls]).length
    if (words.length && (across || pts?.length > 2)) {
      const plain = route(box(a), box(b), walls, wires, root.clientWidth, reachOf(how))
      if (plain && (across || (plain.length === 2 && !runsAcross(plain, walls).length))) pts = plain
    }
    if (!pts) continue
    wires.push(pts)
    // An arrow takes its own tone, or else looks as unsettled as what it touches.
    const state = a.dataset.state ?? b.dataset.state
    const looks = link.dataset.tone ? { tone: link.dataset.tone } : state ? { state } : {}
    const { parts, half } = arrow(pts, how)
    for (const { as, d, width } of parts) {
      const path = layer.appendChild(document.createElementNS(NS, 'path'))
      path.setAttribute('d', d)
      path.setAttribute('class', `${as}${as === 'wire' && link.hasAttribute('dashed') ? ' dashed' : ''}`)
      if (width) path.style.strokeWidth = width
      Object.assign(path.dataset, looks, as === 'wire' && { wire: name })
    }
    if (first) for (const w of runsAcross(pts, walls)) problem('crossing', `Arrow ${name} runs across "${labelOf(w.el)}". Move the objects or leave a gap`)
    if (!labelHtml(link)) {
      const hit = layer.appendChild(document.createElementNS(NS, 'path'))
      hit.setAttribute('d', pathData(pts))
      hit.setAttribute('class', 'hit')
      hit.setAttribute('aria-label', `${labelOf(a)} → ${labelOf(b)}`)
      hit.dataset.link = name
    } else named.push({ link, name, pts, half })
  }
  wired = wires
  const lines = wires.flatMap((pts) => pts.slice(1).map((p, i) => ({ x: Math.min(p[0], pts[i][0]) - 3, y: Math.min(p[1], pts[i][1]) - 3, w: Math.abs(p[0] - pts[i][0]) + 6, h: Math.abs(p[1] - pts[i][1]) + 6, pts })))
  for (const { link, name, pts, half } of named) {
    const label = root.appendChild(document.createElement('div'))
    label.className = 'tb-label'
    label.innerHTML = labelHtml(link)
    label.dataset.link = name
    if (!clean(link.textContent)) label.setAttribute('aria-label', link.getAttribute('carry'))
    const w = label.offsetWidth, h = label.offsetHeight
    const at = placeLabel(pts, w, h, solids, [...labels, ...lines.filter((l) => l.pts !== pts)], root.clientWidth, half)
    if (at.beside) label.classList.add('beside')
    label.style.left = `${at.x - w / 2}px`
    label.style.top = `${at.y - h / 2}px`
    labels.push({ x: at.x - w / 2, y: at.y - h / 2, w, h })
  }
}

// ---------------------------------------------------------------- what changed since the previous version

function signatures(html) {
  const doc = new DOMParser().parseFromString(`<div id="tb-board">${html}</div>`, 'text/html')
  const map = new Map()
  const list = [...objects(doc.getElementById('tb-board'))]
  const own = new Set(list.map(([, el]) => el))
  for (const [key, el] of list) {
    const copy = el.cloneNode(true)
    if (el.matches('tb-chart')) copy.textContent = '' // its numbers are compared mark by mark
    const inner = [...el.querySelectorAll('*')], innerCopy = [...copy.querySelectorAll('*')]
    inner.forEach((child, i) => own.has(child) && innerCopy[i].remove())
    map.set(key, clean(copy.outerHTML))
  }
  for (const link of doc.querySelectorAll('tb-link')) map.set(`#${link.id || `${link.getAttribute('from')}>${link.getAttribute('to')}`}`, clean(link.outerHTML))
  const mermaid = [...doc.querySelectorAll('.mermaid')].flatMap((el) => el.textContent.split(/\n|<?[-=.]+[-=.>)]+/).map(clean))
  return { map, mermaid }
}

function changedKeys() {
  if (data.prev == null) return []
  const [now, was] = [signatures(data.source), signatures(data.prev)]
  const marks = root.querySelector('tb-chart') && marksBefore()
  return [...objects(root)].filter(([key, el]) => {
    if (el.closest('.mermaid')) {
      // ponytail: a Mermaid node counts as changed when the pieces of text naming it differ (split at lines and arrows); parse both diagrams if this marks too much.
      const word = key.slice(1).replace(/@\d+$/, '')
      const lines = (m) => m.filter((l) => l.split(/[^\p{L}\p{N}_]+/u).includes(word) || l.includes(word) && key[0] === '~').sort().join('\n')
      return lines(now.mermaid) !== lines(was.mermaid)
    }
    // In a chart that was not there before, or of another kind, the chart is what changed, not each mark in it.
    if (el.dataset.mark) return marks.get(kind(el.closest('tb-chart'))) && el.getAttribute('aria-label') !== marks.get(key)
    return now.map.get(key) !== was.map.get(key)
  }).map(([key]) => key)
}

// ---------------------------------------------------------------- checks an agent cannot do by eye

/** Things that came out in another arrangement than they were written for: nothing overlaps, and still it has to be drawn again. */
function checkLayout(add, screen) {
  if (screen > 640) { // on a phone rows stack on purpose
    for (const row of root.querySelectorAll('.row')) {
      const [a, b] = brokenPair(row) ?? []
      if (a) add('wrap', `The row is too narrow for what is in it, even with narrower words and smaller pictures: "${labelOf(at(b).top >= at(a).bottom ? b : a)}" dropped to the next line, and its arrow runs around the others. Make two rows, or shorten the words on the arrows`)
    }
    for (const cast of stackedCasts()) {
      const kids = [...cast.children].filter(seen)
      add('column', `The ${kids.length} things in the .cast with "${labelOf(kids[0])}" stand in one column. ${cast.closest('.row') ? 'Make two rows of the row it is in' : `The place it is in is ${cast.clientWidth}px wide: give it ${Math.min(kids.length, 5) * 112 - 16}px`}`)
    }
  }
  for (const chart of root.querySelectorAll('tb-chart')) {
    const plot = chart.querySelector(':scope > .tb-plot'), wide = Math.round(at(chart).width)
    if (chart.checkVisibility() && !chart.querySelector(':scope > .tb-error') && (!plot?.firstChild || (plot.clientWidth < 100 && isSqueezed(chart)))) add('empty', `Chart "${labelOf(chart)}" ${plot?.firstChild ? 'is too narrow to read' : 'is not drawn'}: the place it is in is ${wide}px wide. Put style="width: min(100%, 520px)" on that place`)
  }
  const WIDER = 'Put style="width: min(100%, 520px)" on it, or on what it stands in'
  const nameOf = (place) => (place.id ? `"#${place.id}"` : `A <${place.localName}${place.className ? ` class="${place.className}"` : ''}>`)
  const shapes = [...root.querySelectorAll(HTML)].filter((el) => el.offsetWidth < 1 && el.offsetHeight >= 8 && isShape(el))
  for (const place of new Set(shapes.map((el) => el.parentElement))) {
    const all = [...place.children].filter((el) => shapes.includes(el) || isShape(el))
    // A bar of nothing is as wide as it should be.
    if (all.every((el) => shapes.includes(el)) && !all.every(isSized)) add('empty', `${nameOf(place)} does not show: the ${all.length} shape${all.length > 1 ? 's' : ''} in it came out 0px wide. ${WIDER}`)
  }
  // Cells beside each other in a place as narrow as the words over them: too thin to be made out.
  for (const place of new Set([...root.querySelectorAll(HTML)].filter((el) => el.offsetWidth >= 1 && el.offsetWidth < 5 && el.offsetHeight >= 8 && isShape(el)).map((el) => el.parentElement))) {
    const all = [...place.children]
    if (all.length > 1 && !clean(place.textContent) && all.every((el) => el.offsetWidth < 5 && isShape(el) && !isSized(el)) && isSqueezed(place)) add('empty', `${nameOf(place)} is too narrow to make out: the ${all.length} shapes in it came out ${all[0].offsetWidth}px wide. ${WIDER}`)
  }
  for (const [, b, x, y] of touching()) add('touch', `"${labelOf(x)}" and "${labelOf(y)}" touch. Put ${getComputedStyle(b).display === 'inline' ? 'style="margin-bottom: 24px" on the first' : `style="margin-top: 24px" on the ${b === y ? 'second' : 'row the second is in'}`}`)
}

export function check() {
  const found = [...problems]
  const add = (kind, message) => found.push({ kind, level: 'warn', message })
  // Not innerWidth: on a phone that grows with what sticks out.
  const screen = document.documentElement.clientWidth
  const origin = root.getBoundingClientRect()
  const texts = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node; (node = walker.nextNode()); ) {
    const el = node.parentElement
    if (!clean(node.data) || el.closest('tb-link, style, script, template, title, desc, #tb-marks') || getComputedStyle(el).visibility === 'hidden') continue
    const range = document.createRange()
    range.selectNodeContents(node)
    const rects = [...range.getClientRects()].filter((r) => r.width > 1 && r.height > 1)
    for (const r of rects) texts.push({ el, r, text: short(clean(node.data), 30) })
    const svg = el.closest('svg')
    const scale = svg ? Math.abs(el.getScreenCTM?.()?.d ?? svg.getScreenCTM()?.d ?? 1) : 1
    const size = parseFloat(getComputedStyle(el).fontSize) * scale
    if (rects.length && size < (el.closest('tb-slide') ? 12 : 11)) add('small', `"${short(clean(node.data), 30)}" is only ${size.toFixed(1)}px on a ${el.closest('tb-slide') ? 'slide' : `${screen}px screen`}`)
  }
  const told = new Set()
  for (const [i, a] of texts.entries()) for (const b of texts.slice(i + 1)) {
    if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el)) continue
    const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top)
    if (w > 2 && h > 4 && !told.has(a.text + b.text)) {
      told.add(a.text + b.text)
      add('overlap', `Text "${a.text}" overlaps "${b.text}"`)
    }
  }
  for (const el of root.querySelectorAll(SOLID)) {
    if (el.scrollWidth > el.clientWidth + 2) add('overflow', `The content of "${labelOf(el)}" is wider than its box`)
  }
  for (const slide of root.querySelectorAll('tb-slide')) {
    const s = slide.getBoundingClientRect(), inside = [...slide.children, ...slide.querySelectorAll(`${SOLID}, .group, table, img, svg`)].map((el) => el.getBoundingClientRect())
    const all = [...inside, ...texts.filter((t) => slide.contains(t.el)).map((t) => t.r)].filter((r) => r.width && r.height)
    const out = Math.round(Math.max(...all.map((r) => Math.max(r.bottom - s.bottom, r.right - s.right, s.left - r.left, s.top - r.top))))
    // Half a diamond may stand out at the end of a schedule.
    for (const el of slide.children) if (el.scrollWidth > el.clientWidth + 11 && el.clientWidth) add('slide', `Something on slide "${labelOf(slide)}" is ${el.scrollWidth - el.clientWidth}px too wide for its margins`)
    if (overSource(slide) > 2) add('slide', `The source line of slide "${labelOf(slide)}" is covered. Say less above it`)
    if (out > 1) add('slide', `The content of slide "${labelOf(slide)}" goes ${out}px past its edge. Say less, or make two slides`)
  }
  checkLayout(add, screen)
  const solids = [...root.querySelectorAll('.box, .db, .person')]
  for (const label of root.querySelectorAll('.tb-label')) {
    const l = label.getBoundingClientRect()
    for (const el of solids) {
      const r = el.getBoundingClientRect()
      const w = Math.min(l.right, r.right) - Math.max(l.left, r.left), h = Math.min(l.bottom, r.bottom) - Math.max(l.top, r.top)
      if (w > 4 && h > 4) add('overlap', `Arrow label "${labelOf(label)}" covers "${labelOf(el)}". Shorten it or widen the gap`)
    }
  }
  for (const label of root.querySelectorAll('.tb-label.beside')) {
    const b = box(label)
    if (wired.some((pts) => pts.slice(1).some((p, i) => cutsBox([pts[i], p], b, -2)))) add('strike', `An arrow runs through the label "${labelOf(label)}". Shorten it or widen the gap`)
  }
  // Lines drawn over words, unless something opaque sits between them.
  const opaque = (el) => {
    const s = getComputedStyle(el)
    const paint = el instanceof SVGElement && !(el instanceof SVGSVGElement) ? s.fill : s.backgroundColor
    return !/^(none|transparent)|, 0\)$|\/ 0\)$/.test(paint)
  }
  for (const line of root.querySelectorAll('svg path, svg line, svg polyline')) {
    const s = getComputedStyle(line)
    if (line.closest('defs, marker, #tb-lines, .tb-pic, tb-chart') || s.stroke === 'none' || (line.tagName !== 'line' && s.fill !== 'none')) continue
    const m = line.getScreenCTM(), len = line.getTotalLength?.() ?? 0
    if (!m || !len) continue
    const hit = new Set()
    for (let d = 6; d < len - 6; d += 5) {
      const p = line.getPointAtLength(d).matrixTransform(m)
      for (const t of texts) {
        if (hit.has(t) || p.x < t.r.left + 2 || p.x > t.r.right - 2 || p.y < t.r.top + 4 || p.y > t.r.bottom - 4) continue
        const stack = document.elementsFromPoint(p.x, p.y), at = stack.indexOf(line)
        if (at < 0 || (line.matches('[mask]') && cleared.has(t.el.closest('text'))) || stack.slice(0, at).some((el) => !['text', 'tspan'].includes(el.tagName) && opaque(el))) continue
        hit.add(t)
        add('strike', `A line runs through the text "${t.text}"`)
      }
    }
  }
  if (document.documentElement.scrollWidth > screen + 2) {
    const loose = (el) => !el.closest('.tb-scroll, .mermaid, #tb-lines')
    const past = [...root.querySelectorAll('*')].find((el) => el.getBoundingClientRect().right > screen + 2 && labelOf(el) && loose(el))
    // Words can stick out of a thing that is not too wide itself.
    const words = !past && texts.find(({ el, r }) => r.right > screen + 2 && loose(el))
    add('wide', `The board is ${document.documentElement.scrollWidth}px wide on a ${screen}px screen, so the whole page scrolls sideways${past ? `. "${labelOf(past)}" sticks out: look for a fixed width, which max-width: 100% would hold back, or for words that cannot break` : words ? `. The words "${words.text}" stick out of their line. Put style="${/^(pre|nowrap)$/.test(getComputedStyle(words.el).whiteSpace) ? 'white-space: pre-wrap; ' : ''}overflow-wrap: anywhere" on them` : ''}`)
  }
  for (const el of root.querySelectorAll('.tb-scroll, div.mermaid')) {
    if (el.scrollWidth > el.clientWidth * 1.15) add('sideways', `Only the left ${Math.round((el.clientWidth / el.scrollWidth) * 100)}% of a drawing shows on a ${screen}px screen. Boxes with <tb-link> stack to fit; a drawing does not`)
  }
  for (const t of texts) {
    if (!t.el.closest('.tb-scroll, .mermaid, #tb-lines') && (t.r.left < -1 || t.r.right > Math.max(screen, document.documentElement.scrollWidth) + 1)) add('cut', `"${t.text}" is cut off at the edge of the screen`)
  }
  const ids = [...root.querySelectorAll('[id]')].filter((el) => !el.closest('.mermaid, #tb-lines')).map((el) => el.id)
  for (const id of new Set(ids.filter((id, i) => ids.indexOf(id) !== i))) found.push({ kind: 'id', level: 'error', message: `The id "${id}" is used more than once; comments and arrows need unique ids` })
  return { problems: found, objects: [...objects(root)].map(([key, el]) => ({ key, label: labelOf(el) })), height: Math.ceil(root.scrollHeight), top: origin.top }
}

// ---------------------------------------------------------------- pointing and marks

const state = { marks: [], picked: null, changed: [], showChanged: false }
const byKey = () => new Map(objects(root))

function paint() {
  const map = byKey()
  root.querySelectorAll('.tb-picked, .tb-changed').forEach((el) => el.classList.remove('tb-picked', 'tb-changed'))
  if (state.showChanged) for (const key of state.changed) map.get(key)?.classList.add('tb-changed')
  map.get(state.picked)?.classList.add('tb-picked')
  root.querySelector('#tb-marks')?.remove()
  const layer = root.appendChild(document.createElement('div'))
  layer.id = 'tb-marks'
  layer.style.setProperty('--pin', state.pin ?? 1)
  const used = [], size = state.pin ?? 1
  for (const mark of state.marks) {
    const el = map.get(mark.key)
    if (!el) continue
    const r = box(el)
    const pin = layer.appendChild(document.createElement('button'))
    pin.className = `tb-pin${mark.answered ? ' answered' : ''}${mark.old ? ' old' : ''}`
    pin.textContent = `${mark.answered ? '↩ ' : ''}${mark.count}`
    pin.setAttribute('aria-label', mark.title)
    const x = Math.min(Math.max(r.x + r.w - 4, 18 * size), root.clientWidth - 18 * size)
    let y = Math.max(r.y, 16 * size)
    while (used.some(([u, v]) => Math.abs(u - x) < 26 * size && Math.abs(v - y) < 26 * size)) y += 28 * size
    used.push([x, y])
    pin.style.left = `${x}px`
    pin.style.top = `${y}px`
    pin.addEventListener('click', (e) => {
      e.stopPropagation()
      tell({ type: 'pick', key: mark.key, label: labelOf(el) })
    })
  }
}

/**
 * Chromium may apply the place and scale of a sandboxed frame twice to the click it makes of a tap: the click lands on
 * something else, or outside the frame and never comes. Where the finger was is right, so such a click is made again there.
 * A click close to the finger is left alone: browsers move a tap to a link or a button right beside it.
 */
function mendTaps() {
  let down = null, tap = null, timer, moved = -Infinity
  const far = (a, b, by) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) > by * (state.pin ?? 1) // px on the screen
  const forget = () => (clearTimeout(timer), (down = tap = null))
  const click = () => {
    clearTimeout(timer)
    tap.done = true
    tap.target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, clientX: tap.clientX, clientY: tap.clientY }))
  }
  addEventListener('scroll', () => (moved = performance.now()), { capture: true, passive: true })
  addEventListener('pointercancel', forget, true)
  addEventListener('pointerdown', (e) => {
    forget()
    if (e.pointerType === 'touch' && e.isPrimary) down = { clientX: e.clientX, clientY: e.clientY, at: performance.now(), stops: performance.now() - moved < 100 }
  }, true)
  addEventListener('pointerup', (e) => {
    if (!down || far(e, down, 15)) return forget()
    tap = { target: e.target, clientX: e.clientX, clientY: e.clientY }
    // No click is due after a long press, nor after a touch that only stops the scrolling.
    if (!down.stops && performance.now() - down.at < 500 && e.target.closest?.('[data-tb], .tb-pin, a[href], summary')) timer = setTimeout(click, 100)
  }, true)
  addEventListener('click', (e) => {
    if (!tap || !e.isTrusted || !e.detail) return // the last: a key pressed on a link or a button
    if (!tap.done && !far(e, tap, 20)) return forget()
    e.preventDefault()
    e.stopImmediatePropagation()
    if (!tap.done) click()
  }, true)
}

/** The drawing as it stands, for a file that has to show something where no scripts run. */
function still() {
  const copy = root.cloneNode(true)
  copy.querySelectorAll('script, #tb-marks').forEach((el) => el.remove())
  return copy.outerHTML
}

/**
 * Tells the page where the reader is, for the next version of the board to open there. What is being talked about counts by
 * its place on the screen: pixels from the top lead somewhere else once a redraw has put something above it.
 */
let whole = false, about = null, alike = 0 // whether all of it was in sight when the reader last scrolled or chose it, and how many go by its words
const countAlike = (key) => [...byKey().keys()].filter((k) => k.replace(/@\d+$/, '') === key?.replace(/@\d+$/, '')).length
function place(scrolled) {
  const r = root.querySelector('.tb-picked')?.getBoundingClientRect()
  // An answer can make the conversation cover it without any scrolling: the reader still had it in sight.
  if (scrolled || about !== state.picked) whole = !!r && r.top > -1 && r.bottom < innerHeight + 1
  if (about !== state.picked) alike = countAlike(about = state.picked)
  const seen = r && (whole || (r.bottom > 0 && r.top < innerHeight))
  tell({ type: 'scroll', y: scrollY, key: seen ? state.picked : null, top: seen ? r.top : 0, whole, alike })
}

function goBack({ y, key, top, whole, alike }) {
  scrollTo(0, y)
  // With more or fewer things of the same words than before, the key may be that of another one: the pixels are the better guess.
  const el = key && countAlike(key) === alike && byKey().get(key)
  if (!el) return
  scrollBy(0, el.getBoundingClientRect().top - top)
  // It may have grown, or the conversation has. Somebody who had only a part of it in sight is reading right there, and stays.
  if (whole) el.scrollIntoView({ block: 'nearest' })
}

function listen() {
  document.body.classList.add('tb-live')
  mendTaps()
  const pick = (e) => {
    const el = e.target.closest?.('[data-tb]')
    if (e.target.closest?.('a[href], summary') || (e.type === 'click' && !getSelection().isCollapsed)) return
    tell(el ? { type: 'pick', key: el.dataset.tb, label: labelOf(el) } : { type: 'pick', key: null })
  }
  document.addEventListener('click', pick)
  document.addEventListener('keydown', (e) => e.key === 'Enter' && e.target.dataset?.tb && pick(e))
  document.addEventListener('pointerover', (e) => {
    root.querySelector('.tb-hover')?.classList.remove('tb-hover')
    if (e.pointerType === 'mouse' && matchMedia('(hover: hover)').matches) e.target.closest?.('[data-tb]')?.classList.add('tb-hover')
  })
  addEventListener('message', ({ source, data: m }) => {
    if (source !== parent || m?.tb !== 1) return
    if (m.type === 'state') Object.assign(state, m.state)
    if (m.type === 'scroll') return goBack(m)
    if (m.type === 'still') return tell({ type: 'still', html: still() })
    root.querySelector('.tb-hover')?.classList.remove('tb-hover')
    if (m.type === 'reveal') byKey().get(m.key)?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    paint()
    if (m.type === 'state') place(false)
  })
  addEventListener('scroll', () => place(true), { passive: true })
  // Both widths: a board of slides is always as wide, but its rows stack by the width of the frame, which has no size at all until the page around it gives it a place.
  const size = () => `${root.clientWidth} ${document.documentElement.clientWidth}`
  let drawn = size()
  const watch = new ResizeObserver(async () => {
    if (size() === drawn) return
    drawn = size()
    layout(false)
    if (await fitTalks()) layout(false)
  })
  for (const el of [root, document.documentElement]) watch.observe(el)
  // A frame can open before it has a place on the page. Its words ask for their typeface when it gets one, and were measured in another.
  document.fonts.addEventListener('loadingdone', () => layout(false))
}

function layout(first) {
  settle()
  drawCharts(root, first)
  fitWords()
  fitNames()
  drawLinks(first)
  for (const [key, el] of objects(root)) {
    el.dataset.tb = key
    if (key[0] === '#') el.setAttribute('tabindex', '0')
  }
  paint()
}

drawIcons()
drawPics()
drawSchedule()
await drawMermaid()
await fontsFor([...root.querySelectorAll('tb-chart, tb-link')]) // arrows measure their words as well
keepReadable()
void root.offsetWidth // words ask for their fonts when they are laid out
await document.fonts.ready
layout(true)
if (document.fonts.status === 'loading') { // charts add words of their own
  await document.fonts.ready
  layout(false)
}
if (await fitTalks()) layout(false) // after the charts, which take their height
state.changed = changedKeys()
globalThis.talkboardCheck = check
globalThis.talkboardStill = still
if (parent !== window) {
  listen()
  tell({ type: 'ready', keys: [...byKey().keys()], changed: state.changed, title: clean(root.querySelector('h1')?.textContent) })
}
document.documentElement.dataset.ready = '1'
