// Charts: <tb-chart type="bars" focus="Tokyo">, with the numbers as CSV inside. D3 does the arithmetic, the look is decided here.
// Every chart is drawn at the width it gets, so words keep their size on a phone and in a slide.

const d3 = () => window.d3
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const pen = document.createElement('canvas').getContext('2d')
const r1 = (n) => Math.round(n * 10) / 10

/** "¥1,200" → 1200, "12%" → 12, "" → null, "x" → NaN */
const number = (s) => {
  const v = (s ?? '').trim().replace(/[−–]/g, '-').replace(/[,\s¥$€£%]/g, '')
  return v === '' ? null : Number(v)
}
export const list = (s) => (s ?? '').split(',').map((x) => x.trim()).filter(Boolean)

/** The CSV between the tags. Notes are elements of their own and do not count. */
export function table(el) {
  const text = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join('\n').replace(/^[ \t]+/gm, '').trim()
  const [head = [], ...rows] = d3().csvParseRows(text).map((r) => r.map((c) => c.trim())).filter((r) => r.some(Boolean))
  return { head, rows }
}

// ---------------------------------------------------------------- what every type draws with

class Sheet {
  constructor(el, w, { head, rows }, tight = []) {
    this.el = el
    this.w = w
    this.head = head
    this.rows = rows
    this.names = rows.map((r) => r[0])
    this.out = []
    this.top = [] // words that lie over a limit line
    this.words = []
    this.told = [] // what the agent should know, though it was drawn
    this.busy = [] // where words and dots are, so notes keep off them
    this.at = new Map() // name → the point a note leads to
    this.solid = [] // the bars, { name, row, box }: notes keep off them as well
    this.tags = new Map() // name → where its number is, for a note to lead to when there is no place at the point
    this.tight = tight // the notes that found no free place when this was drawn before, { row, under, high }
    this.focus = list(el.getAttribute('focus'))
    this.used = new Map() // name → its colour
    this.unit = el.getAttribute('unit') ?? ''
    this.font = getComputedStyle(el).fontFamily
    this.lang = document.documentElement.lang || 'en'
    this.asked = Number(el.getAttribute('height')) || (el.closest('tb-slide') && el.room > 80 ? el.room : 0)
    this.wide = w >= 520
  }

  fail(message) {
    throw new Error(message)
  }

  /** One column of numbers; a cell that is no number is named. */
  col(i, { gaps = false } = {}) {
    return this.rows.map((r) => {
      const v = number(r[i])
      if (Number.isNaN(v) || (v === null && !gaps)) this.fail(`"${r[i] ?? ''}" in the row "${r[0]}" is not a number`)
      return v
    })
  }

  need(columns, example) {
    if (this.head.length < columns || !this.rows.length) this.fail(`needs lines like "${example}", with a first line that names the columns`)
  }

  /** All number columns as series: { name, i, values }. */
  series() {
    return this.head.slice(1).map((name, i) => ({ name, i, values: this.col(i + 1, { gaps: true }) }))
  }

  num(v, short = false, unit = this.unit) {
    const f = new Intl.NumberFormat(this.lang, short && Math.abs(v) >= 10000 ? { notation: 'compact', maximumFractionDigits: 1 } : { maximumFractionDigits: Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 1 ? 1 : 2 })
    const s = f.format(Math.abs(v)), sign = v < 0 ? '−' : ''
    return /^[¥$€£]/.test(unit) ? sign + unit + s : sign + s + unit
  }

  /** The colour of a name. With a focus, everything else steps back to grey. */
  color(name, i = 0) {
    if (this.dim(name)) return 'var(--rest)'
    const c = `var(--c${((this.focus.length ? this.focus.indexOf(name) : i) % 8) + 1})`
    this.used.set(name, c)
    return c
  }
  dim(name) {
    return this.focus.length > 0 && !this.focus.includes(name)
  }

  width(s, size = 14, weight = 400) {
    pen.font = `${weight} ${size}px ${this.font}`
    return pen.measureText(s).width
  }

  text(x, y, s, { size = 14, weight = 400, anchor = 'start', color = 'var(--ink)', cls = '', halo = false } = {}) {
    if (s === '' || s == null) return ''
    const w = this.width(s, size, weight), left = anchor === 'end' ? x - w : anchor === 'middle' ? x - w / 2 : x
    this.busy.push([left, y - size, w, size * 1.25])
    this.words.push(this.busy.at(-1))
    return `<text x="${r1(x)}" y="${r1(y)}" font-size="${size}"${weight !== 400 ? ` font-weight="${weight}"` : ''}${anchor !== 'start' ? ` text-anchor="${anchor}"` : ''} style="fill:${color}"${halo ? ' class="halo"' : cls ? ` class="${cls}"` : ''}>${esc(s)}</text>`
  }

  /** Something a person can point at. */
  mark(name, label, inner, point) {
    if (point) this.at.set(name, point)
    this.out.push(`<g class="m" data-mark="${esc(name)}" aria-label="${esc(label)}">${inner}</g>`)
  }
  add(...s) {
    this.out.push(...s)
  }
  /** Room for notes over or under one row of bars that lie. */
  spare(row, under) {
    return Math.max(0, ...this.tight.filter((t) => t.row === row && t.under === under).map((t) => t.high))
  }
  /** The height of one row in `high`, beside the room for notes. Rows that would become lower than `least` give none. */
  share(high, least) {
    const row = () => (high - this.rows.reduce((sum, _, k) => sum + this.spare(k, false) + this.spare(k, true), 0)) / this.rows.length
    if (row() < least) this.tight = []
    return row()
  }

  /** Horizontal lines, their numbers at the left in a gutter of their own; the unit stands once, at the top. Returns where the drawing starts. */
  gutter(y, count = 4) {
    return Math.ceil(Math.max(...y.ticks(count).map((t, i, all) => this.width(this.tick(t, i === all.length - 1), 12)))) + 10
  }
  tick(v, unit) {
    return unit ? this.num(v, true) : this.num(v, true, '')
  }
  grid(y, x1, count = 4) {
    const x0 = this.gutter(y, count)
    y.ticks(count).forEach((t, i, all) => {
      this.add(`<line x1="${x0}" x2="${r1(x1)}" y1="${r1(y(t))}" y2="${r1(y(t))}" class="${t === 0 ? 'base' : 'grid'}"/>`)
      this.add(this.text(0, y(t) + 4, this.tick(t, i === all.length - 1), { size: 12, color: 'var(--soft)' }))
    })
    return x0
  }

  /** 2026-04-01 → "Apr 1", in the language of the board; the year only where there are several. */
  dates(names) {
    if (!names.every((n) => /^\d{4}-\d{1,2}(-\d{1,2})?$/.test(n))) return names
    const far = names[0].slice(0, 4) !== names.at(-1).slice(0, 4)
    return names.map((n) => new Intl.DateTimeFormat(this.lang, { timeZone: 'UTC', year: far ? 'numeric' : undefined, month: 'short', day: n.length > 7 ? 'numeric' : undefined }).format(new Date(`${n.length > 7 ? n : `${n}-01`}T00:00:00Z`)))
  }

  /** Words under the columns: first and last always, the others as far as they fit. */
  under(names, x, y, align = 'edge') {
    // Days are marked where a month begins, when the rows have three such days or more.
    const months = names.flatMap((n, i) => (/^\d{4}-\d{1,2}-0?1$/.test(n) ? [i] : [])), marks = months.length > 2 ? [...new Set([0, ...months])] : names.map((_, i) => i)
    names = this.dates(names)
    const all = names.map((n, i) => {
      const words = n, w = this.width(words, 12), last = i === names.length - 1
      const anchor = align === 'edge' && i === 0 ? 'start' : align === 'edge' && last ? 'end' : 'middle', left = anchor === 'start' ? x(i) : anchor === 'end' ? x(i) - w : x(i) - w / 2
      return { words, anchor, i, left, right: left + w }
    })
    // Every second, third … one, the first and the last always, and never two that touch.
    const free = (step) => {
      const kept = marks.filter((_, k) => k % step === 0).map((i) => all[i]).filter((t) => t !== all.at(-1))
      while (kept.length > 1 && kept.at(-1).right + 10 > all.at(-1).left) kept.pop()
      return [...kept, all.at(-1)]
    }
    let step = 1
    while (step < marks.length && free(step).some((t, k, a) => k && t.left < a[k - 1].right + 10)) step++
    for (const { words, anchor, i } of free(step)) this.add(this.text(x(i), y, words, { size: 12, anchor, color: 'var(--soft)' }))
  }

  /** Moves labels apart that want the same height; returns their heights in the order given. */
  spread(ys, gap, min, max) {
    const o = ys.map((y, i) => ({ y: Math.max(min, Math.min(max, y)), i })).sort((a, b) => a.y - b.y)
    for (let n = 0; n < 60; n++) {
      let moved = false
      for (let k = 1; k < o.length; k++) {
        const over = gap - (o[k].y - o[k - 1].y)
        if (over > 0.1) (o[k - 1].y -= over / 2), (o[k].y += over / 2), (moved = true)
      }
      if (o.length && o[0].y < min) { const d = min - o[0].y; o[0].y += d }
      if (o.length && o.at(-1).y > max) { const d = o.at(-1).y - max; o.at(-1).y -= d }
      if (!moved) break
    }
    const out = []
    for (const { y, i } of o) out[i] = y
    return out
  }

  /** Series names as chips in one or more lines; returns the height used. */
  legend(items, x = 0, y = 12) {
    let cx = x
    for (const { name, color } of items) {
      const w = this.width(name, 13) + 34
      if (cx > x && cx + w - 16 > this.w) (cx = x), (y += 20)
      this.add(`<rect x="${r1(cx)}" y="${y - 10}" width="11" height="11" rx="3" style="fill:${color}"/>`, this.text(cx + 17, y, name, { size: 13 }))
      cx += w
    }
    return y + 12
  }

  /** What pale and deep stand for, at the right. */
  scale(a, b, y) {
    const [from, to] = [this.num(a), this.num(b)], end = this.w - this.width(to, 12) - 6, left = end - 90
    this.add(this.text(left - 6, y, from, { size: 12, anchor: 'end', color: 'var(--soft)' }), ...d3().range(6).map((i) => `<rect x="${r1(left + i * 15)}" y="${y - 11}" width="13" height="13" rx="3" style="fill:${shade(i / 5)}"/>`), this.text(end + 6, y, to, { size: 12, color: 'var(--soft)' }))
    return y + 6
  }

  cut(s, room, size = 14) {
    if (this.width(s, size) <= room) return s
    while (s.length > 1 && this.width(s + '…', size) > room) s = s.slice(0, -1)
    return s + '…'
  }
}

/** From a to b, without the pieces that are taken. */
const gaps = (a, b, taken) => {
  const out = []
  for (const [p, q] of taken.sort((x, y) => x[0] - y[0])) { if (p > a) out.push([a, Math.min(p, b)]); a = Math.max(a, q) }
  return a < b ? [...out, [a, b]] : out
}
/** A bar that is round at its end and square where it starts. */
const bar = (x, y, w, h, r = 4, side = 'right') => {
  const q = Math.max(0, Math.min(r, (side === 'right' || side === 'left' ? w : h) , (side === 'right' || side === 'left' ? h : w) / 2))
  if (side === 'right') return `M${r1(x)} ${r1(y)}h${r1(w - q)}a${q} ${q} 0 0 1 ${q} ${q}v${r1(h - 2 * q)}a${q} ${q} 0 0 1 ${-q} ${q}h${r1(q - w)}z`
  if (side === 'left') return `M${r1(x + w)} ${r1(y)}h${r1(q - w)}a${q} ${q} 0 0 0 ${-q} ${q}v${r1(h - 2 * q)}a${q} ${q} 0 0 0 ${q} ${q}h${r1(w - q)}z`
  if (side === 'down') return `M${r1(x)} ${r1(y)}v${r1(h - q)}a${q} ${q} 0 0 0 ${q} ${q}h${r1(w - 2 * q)}a${q} ${q} 0 0 0 ${q} ${-q}v${r1(q - h)}z`
  return `M${r1(x)} ${r1(y + h)}v${r1(q - h)}a${q} ${q} 0 0 1 ${q} ${-q}h${r1(w - 2 * q)}a${q} ${q} 0 0 1 ${q} ${q}v${r1(h - q)}z`
}
const path = (d, style, cls = '') => `<path d="${d}"${cls ? ` class="${cls}"` : ''} style="${style}"/>`
const dot = (x, y, r, color) => `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(r)}" class="dot" style="fill:${color}"/>`
const hit = (x, y, r = 12) => `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r}" class="hit"/>`
/** From pale to deep, for amounts: 0…1. */
const shade = (p) => (p < 0.5 ? `color-mix(in oklab, var(--s1) ${r1(p * 200)}%, var(--s0))` : `color-mix(in oklab, var(--s2) ${r1(p * 200 - 100)}%, var(--s1))`)
const onShade = (p) => `var(--on-s${p < 0.38 ? 0 : p < 0.68 ? 1 : 2})`

/** Where the first column lies on a time or number line; words get equal steps. */
function along(names, x0, x1) {
  const date = names.every((n) => /^\d{4}-\d{1,2}(-\d{1,2})?$/.test(n)), n = names.map((s) => (date ? Date.parse(s.length < 8 ? `${s}-01` : s) : number(s)))
  const ok = names.length > 1 && n.every((v, i) => Number.isFinite(v) && (!i || v > n[i - 1]))
  const s = d3().scaleLinear(ok ? [n[0], n.at(-1)] : [0, Math.max(1, names.length - 1)], [x0, x1])
  return (i) => s(ok ? n[i] : i)
}

/** Whole percents that add up to 100. */
const percents = (V) => {
  const sum = d3().sum(V), exact = V.map((v) => (v / sum) * 100), n = exact.map(Math.floor)
  for (const k of d3().range(V.length).sort((p, q) => exact[q] - n[q] - (exact[p] - n[p])).slice(0, 100 - d3().sum(n))) n[k]++
  return n
}
/** Parts of one whole, from deep to pale. */
const part = (s, k) => (s.focus.length ? s.color(s.names[k]) : shade(1 - (k * 0.78) / Math.max(1, s.names.length - 1)))

/** How dense the numbers lie at each place of `at`; `range` is that of all groups together. */
const density = (v, at, range) => {
  const w = Math.max(1e-9, 1.17 * Math.min(d3().deviation(v) || range / 10, range / 5) * v.length ** -0.2)
  return at.map((t) => d3().mean(v, (u) => Math.exp(-0.5 * ((t - u) / w) ** 2)) / w)
}

/** From where to where bars stand, with room for notes over them. Notes that would take more than half of it get none, and the check speaks of them. */
const standing = (s, foot, top) => {
  const high = Math.max(0, ...s.tight.map((t) => t.high))
  return [foot, high > (foot - top) / 2 ? top : top + high]
}

const extent = (values, zero = true) => {
  const v = values.filter((x) => x != null)
  let [a, b] = d3().extent(v)
  if (zero || (a > 0 && a < (b - a) * 0.6)) (a = Math.min(0, a)), (b = Math.max(0, b))
  if (a === b) b = a + 1
  return [a, b]
}

// ---------------------------------------------------------------- the types: each draws and returns its height

const TYPES = {
  bars(s) {
    s.need(2, 'Tokyo,14')
    const many = s.series(), one = many.length === 1
    const left = Math.min(s.w * 0.36, Math.max(...s.names.map((n) => s.width(n, 14, 600))) + 14)
    let y = one ? 4 : s.legend(many.map((m) => ({ name: m.name, color: s.color(m.name, m.i) }))) + 8
    const row = s.asked ? s.share(s.asked - y, many.length * 14 + 8) : one ? 38 : many.length * 18 + 20, thick = one ? Math.min(26, row * 0.62) : Math.min(16, (row - 14) / many.length - 2)
    const all = many.flatMap((m) => m.values), [a, b] = extent(all)
    const room = Math.max(...all.map((v) => s.width(s.num(v ?? 0), 14, 700))) + 10
    const x = d3().scaleLinear([a, b], [left + (a < 0 ? room : 0), s.w - room])
    s.lying = true
    s.rows.forEach((r, k) => {
      y += s.spare(k, false)
      const mid = y + row / 2, block = many.length * (thick + 2) - 2
      s.add(s.text(left - 14 + (a < 0 ? 0 : 0), mid + 5, s.cut(r[0], left - 14), { anchor: 'end', weight: s.dim(r[0]) && one ? 400 : 600, color: s.dim(r[0]) && one ? 'var(--soft)' : 'var(--ink)' }))
      many.forEach((m, j) => {
        const v = m.values[k]
        if (v == null) return
        const top = mid - block / 2 + j * (thick + 2), x0 = x(Math.min(0, v)), w = Math.max(1.5, Math.abs(x(v) - x(0))), color = one ? s.color(r[0], 0) : s.color(m.name, m.i)
        const end = v < 0 ? x0 - 7 : x0 + w + 7
        s.mark(one ? r[0] : `${r[0]}, ${m.name}`, `${one ? r[0] : `${r[0]}, ${m.name}`}: ${s.num(v)}`,
          path(bar(x0, top, w, thick, 4, v < 0 ? 'left' : 'right'), `fill:${color}`), [v < 0 ? x0 : x0 + w, top + thick / 2])
        s.top.push(s.text(end, top + thick / 2 + 5, s.num(v), { size: one ? 14 : 12, weight: 700, halo: true, anchor: v < 0 ? 'end' : 'start', color: s.dim(one ? r[0] : m.name) ? 'var(--soft)' : 'var(--ink)' }))
        s.tags.set(one ? r[0] : `${r[0]}, ${m.name}`, s.words.at(-1))
        s.solid.push({ name: one ? r[0] : `${r[0]}, ${m.name}`, row: k, under: j > 0, box: [x0, top, w, thick] })
      })
      y += row + s.spare(k, true)
    })
    if (a < 0) s.add(`<line x1="${r1(x(0))}" x2="${r1(x(0))}" y1="0" y2="${r1(y)}" class="base"/>`)
    s.line = { x, y0: 0, y1: y }
    return y + 4
  },

  columns(s) {
    s.need(2, '2026,14')
    const many = s.series(), one = many.length === 1, h = s.asked || (s.wide ? 300 : 260), top = (one ? 0 : s.legend(many.map((m) => ({ name: m.name, color: s.color(m.name, m.i) })))) + 24, foot = h - 24
    const [a, b] = extent(many.flatMap((m) => m.values)), y = d3().scaleLinear([a, b], standing(s, a < 0 ? foot - 20 : foot, top))
    const labels = one && s.w / s.rows.length > Math.max(...many[0].values.map((v) => s.width(s.num(v ?? 0, true), 13, 700))) + 4
    const left = labels ? 0 : s.grid(y, s.w), step = (s.w - left) / s.rows.length, thick = Math.min(one ? 56 : 24, (step * 0.72) / many.length - 2), block = many.length * (thick + 2) - 2
    s.rows.forEach((r, k) => many.forEach((m, j) => {
      const v = m.values[k]
      if (v == null) return
      const x = left + step * (k + 0.5) - block / 2 + j * (thick + 2), y0 = y(Math.max(0, v)), hh = Math.max(1.5, Math.abs(y(v) - y(0))), name = one ? r[0] : `${r[0]}, ${m.name}`, color = one ? s.color(r[0], 0) : s.color(m.name, m.i)
      s.mark(name, `${name}: ${s.num(v)}`, path(bar(x, y0, thick, hh, 4, v < 0 ? 'down' : 'up'), `fill:${color}`), [x + thick / 2, v < 0 ? y0 + hh : y0 - (labels ? 20 : 0)])
      if (labels) s.top.push(s.text(x + thick / 2, v < 0 ? y0 + hh + 16 : y0 - 7, s.num(v, true), { size: 13, weight: 700, anchor: 'middle', halo: true, color: s.dim(r[0]) ? 'var(--soft)' : 'var(--ink)' }))
      if (labels) s.tags.set(name, s.words.at(-1))
      s.solid.push({ name, row: k, box: [x, y0, thick, hh] })
    }))
    s.add(`<line x1="${left}" x2="${s.w}" y1="${r1(y(0))}" y2="${r1(y(0))}" class="base"/>`)
    s.under(s.names, (i) => left + step * (i + 0.5), h - 4, 'middle')
    s.line = { y, x0: left, x1: s.w }
    return h
  },

  stack(s) {
    s.need(3, 'Tokyo,14,8,3')
    const many = s.series(), share = s.el.hasAttribute('share'), left = Math.min(s.w * 0.32, Math.max(...s.names.map((n) => s.width(n, 14, 600))) + 14)
    let y = s.legend(many.map((m) => ({ name: m.name, color: s.color(m.name, m.i) }))) + 6
    const sums = s.rows.map((_, k) => d3().sum(many, (m) => m.values[k])), room = share ? 0 : Math.max(...sums.map((v) => s.width(s.num(v), 14, 700))) + 10
    const x = d3().scaleLinear([0, share ? 1 : Math.max(...sums)], [0, s.w - left - room]), row = s.asked ? s.share(s.asked - y, 24) : 46, thick = Math.min(32, row * 0.7)
    s.lying = true
    s.rows.forEach((r, k) => {
      let at = left
      y += s.spare(k, false)
      s.add(s.text(left - 14, y + row / 2 + 5, s.cut(r[0], left - 14), { anchor: 'end', weight: 600 }))
      for (const m of many) {
        const v = m.values[k]
        if (!v) continue
        const w = x(share ? v / sums[k] : v), shown = share ? `${Math.round((v / sums[k]) * 100)}%` : s.num(v), inside = w > s.width(shown, 13, 700) + 5
        s.mark(`${r[0]}, ${m.name}`, `${r[0]}, ${m.name}: ${s.num(v)}${share ? ` (${shown})` : ''}`,
          `<rect x="${r1(at)}" y="${r1(y + (row - thick) / 2)}" width="${r1(Math.max(1, w - 2))}" height="${r1(thick)}" rx="3" style="fill:${s.color(m.name, m.i)}"/>` + (inside ? s.text(at + (w - 2) / 2, y + row / 2 + 5, shown, { size: 13, weight: 700, anchor: 'middle', color: s.dim(m.name) ? 'var(--ink)' : `var(--on-c${(s.focus.length ? s.focus.indexOf(m.name) : m.i) % 8 + 1}, #fff)` }) : ''), [at + w / 2, y + (row - thick) / 2])
        s.solid.push({ name: `${r[0]}, ${m.name}`, row: k, box: [at, y + (row - thick) / 2, w, thick] })
        at += w
      }
      if (!share) s.add(s.text(at + 8, y + row / 2 + 5, s.num(sums[k]), { weight: 700 }))
      y += row
    })
    return y + 2
  },

  line(s, area = false) {
    s.need(2, '2026-01,14')
    const many = s.series(), one = many.length === 1, h = s.asked || (s.wide ? 320 : 280), foot = h - 24
    const ends = many.map((m) => { let k = m.values.length - 1; while (k > 0 && m.values[k] == null) k--; return k })
    const tag = (m, k) => [m.name, s.num(m.values[k], true)]
    const room = Math.max(...many.map((m, i) => (one ? s.width(s.num(m.values[ends[i]], true), 20, 700) : s.width(m.name, 13, 700) + 6 + s.width(s.num(m.values[ends[i]], true), 13)))) + 14
    const right = s.w - Math.min(room, s.w * 0.42), y = d3().scaleLinear(extent(many.flatMap((m) => m.values), area), [foot - 2, 12]).nice(4)
    const left = s.grid(y, right), x = along(s.names, left, right - 6), each = (right - left) / s.rows.length
    const order = [...many].sort((p, q) => s.dim(q.name) - s.dim(p.name))
    const curve = s.el.hasAttribute('smooth') ? d3().curveMonotoneX : d3().curveLinear
    for (const m of order) {
      const color = s.color(m.name, m.i), line = d3().line((_, k) => x(k), (v) => y(v)).defined((v) => v != null).curve(curve)(m.values), id = `g${Math.random().toString(36).slice(2, 8)}`
      let inner = ''
      if (one || area) inner += `<defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" style="stop-color:${color};stop-opacity:.42"/><stop offset="1" style="stop-color:${color};stop-opacity:.02"/></linearGradient></defs>` + path(d3().area((_, k) => x(k), foot - 2, (v) => y(v)).defined((v) => v != null).curve(curve)(m.values), `fill:url(#${id})`)
      inner += path(line, `stroke:${color}`, s.dim(m.name) ? 'line thin' : 'line')
      const k = ends[m.i]
      if (!s.dim(m.name)) inner += dot(x(k), y(m.values[k]), 5, color)
      s.mark(m.name, `${m.name}: ${s.num(m.values[k])}`, inner, [x(k), y(m.values[k])])
    }
    // Every point can be pointed at too, where there is room for a finger or a pointer.
    for (const m of many) m.values.forEach((v, k) => {
      if (v == null) return
      s.at.set(`${s.names[k]}, ${m.name}`, [x(k), y(v)])
      if (one || !s.at.has(s.names[k])) s.at.set(s.names[k], [x(k), y(v)])
      s.busy.push([x(k) - 4, y(v) - 4, 8, 8])
      if ((each > 14 || one) && !s.dim(m.name)) s.mark(`${s.names[k]}, ${m.name}`, `${m.name}, ${s.names[k]}: ${s.num(v)}`, hit(x(k), y(v), Math.min(12, Math.max(4, each / 2))))
    })
    const ys = s.spread(many.map((m, i) => y(m.values[ends[i]])), 18, 14, foot)
    many.forEach((m, i) => {
      const [name, value] = tag(m, ends[i]), color = s.color(m.name, m.i), px = x(ends[i]), py = y(m.values[ends[i]]), lx = right + 8
      if (one) return s.add(s.text(lx - 2, py + 7, value, { size: 20, weight: 700 }))
      if (Math.abs(ys[i] - py) > 3 || px < right - 8) s.add(path(`M${r1(px + 7)} ${r1(py)}L${r1(lx - 4)} ${r1(ys[i])}`, `stroke:${color}`, 'lead'))
      const n = s.cut(name, s.w - lx - s.width(value, 13) - 6, 13)
      s.add(s.text(lx, ys[i] + 5, n, { size: 13, weight: s.dim(m.name) ? 400 : 700, color: s.dim(m.name) ? 'var(--soft)' : `color-mix(in oklab, ${color} 62%, var(--ink))` }), s.text(lx + s.width(n, 13, s.dim(m.name) ? 400 : 700) + 6, ys[i] + 5, value, { size: 13, color: 'var(--soft)' }))
    })
    s.under(s.names, x, h - 4)
    s.line = { y, x0: left, x1: right }
    return h
  },
  area: (s) => TYPES.line(s, true),

  slope(s) {
    s.need(3, 'Tokyo,14,22')
    const a = s.col(1), b = s.col(2), h = s.asked || Math.max(280, s.rows.length * 34 + 60), num = (v) => s.num(v)
    const side = Math.min(s.w * 0.36, Math.max(...s.rows.map((r, k) => s.width(r[0], 14, 700) + s.width(num(a[k]), 14) + 24)))
    const side2 = Math.max(...b.map((v) => s.width(num(v), 16, 700))) + 18
    const x0 = side, x1 = s.w - Math.max(side2, s.width(s.head[2], 14, 700) / 2), y = d3().scaleLinear(d3().extent([...a, ...b]), [h - 16, 54])
    s.add(s.text(x0, 18, s.head[1], { weight: 700, anchor: 'middle' }), s.text(x1, 18, s.head[2], { weight: 700, anchor: 'middle' }))
    for (const x of [x0, x1]) s.add(`<line x1="${r1(x)}" x2="${r1(x)}" y1="30" y2="${h - 4}" class="grid"/>`)
    const ya = s.spread(a.map((v) => y(v)), 19, 44, h - 8), yb = s.spread(b.map((v) => y(v)), 21, 44, h - 8)
    const color = (r, k) => (s.focus.length ? s.color(r[0]) : b[k] >= a[k] ? 'var(--c1)' : 'var(--c2)')
    s.rows.map((r, k) => [r, k]).sort(([p], [q]) => s.dim(q[0]) - s.dim(p[0])).forEach(([r, k]) => {
      const c = color(r, k), dim = s.dim(r[0])
      s.mark(r[0], `${r[0]}: ${num(a[k])} → ${num(b[k])}`, path(`M${r1(x0)} ${r1(y(a[k]))}L${r1(x1)} ${r1(y(b[k]))}`, `stroke:${c}`, dim ? 'line thin' : 'line thick') + dot(x0, y(a[k]), dim ? 3.5 : 5.5, c) + dot(x1, y(b[k]), dim ? 3.5 : 5.5, c)
        + s.text(x0 - 12, ya[k] + 5, num(a[k]), { anchor: 'end', color: 'var(--soft)' }) + s.text(x0 - 18 - s.width(num(a[k])), ya[k] + 5, r[0], { anchor: 'end', weight: dim ? 400 : 700, color: dim ? 'var(--soft)' : 'var(--ink)' })
        + s.text(x1 + 12, yb[k] + 5, num(b[k]), { size: dim ? 14 : 16, weight: dim ? 400 : 700, color: dim ? 'var(--soft)' : 'var(--ink)' }), [(x0 + x1) / 2, (y(a[k]) + y(b[k])) / 2])
    })
    return h
  },

  bump(s) {
    s.need(2, '2026,14,9,20')
    const many = s.series(), n = many.length, h = s.asked || n * 40 + 40
    const ranks = s.rows.map((_, k) => { const o = [...many].sort((p, q) => q.values[k] - p.values[k]); return many.map((m) => o.indexOf(m)) })
    const left = 34, right = s.w - Math.min(s.w * 0.4, Math.max(...many.map((m) => s.width(m.name, 14, 700))) + 26), x = along(s.names, left, right), y = (r) => 22 + (r + 0.5) * ((h - 50) / n)
    for (let r = 0; r < n; r++) s.add(s.text(2, y(r) + 5, String(r + 1), { size: 13, weight: 700, color: 'var(--soft)' }))
    for (const m of [...many].sort((p, q) => s.dim(q.name) - s.dim(p.name))) {
      const c = s.color(m.name, m.i), pts = ranks.map((r, k) => [x(k), y(r[m.i])]), dim = s.dim(m.name), last = ranks.at(-1)[m.i]
      s.mark(m.name, `${m.name}: ${ranks.map((r) => r[m.i] + 1).join(' → ')}`, path(d3().line().curve(d3().curveBumpX)(pts), `stroke:${c}`, dim ? 'line' : 'line fat') + pts.map(([px, py]) => dot(px, py, dim ? 5 : 8, c)).join('')
        + s.text(right + 18, y(last) + 5, s.cut(m.name, s.w - right - 18), { weight: dim ? 400 : 700, color: dim ? 'var(--soft)' : 'var(--ink)' }), [right, y(last)])
      ranks.forEach((r, k) => s.at.set(`${s.names[k]}, ${m.name}`, [x(k), y(r[m.i])]))
    }
    s.under(s.names, x, h - 6, 'middle')
    return h
  },

  dumbbell(s) {
    s.need(3, 'Tokyo,14,22')
    const a = s.col(1), b = s.col(2), left = Math.min(s.w * 0.36, Math.max(...s.names.map((n) => s.width(n, 14, 600))) + 16)
    const top = s.legend([{ name: s.head[1], color: 'var(--rest-deep)' }, { name: s.head[2], color: 'var(--c1)' }]) + 4, row = s.asked ? (s.asked - top) / s.rows.length : 40
    const room = Math.max(...[...a, ...b].map((v) => s.width(s.num(v), 13, 700))) + 14, x = d3().scaleLinear(d3().extent([...a, ...b]), [left + room, s.w - room])
    s.rows.forEach((r, k) => {
      const y = top + row * (k + 0.5), [p, q] = [x(a[k]), x(b[k])], dim = s.dim(r[0]), c = dim ? 'var(--rest-deep)' : s.focus.length ? s.color(r[0]) : 'var(--c1)', up = q >= p, id = `d${Math.random().toString(36).slice(2, 8)}`
      s.add(`<line x1="${r1(left)}" x2="${s.w}" y1="${r1(y)}" y2="${r1(y)}" class="grid"/>`, s.text(left - 16, y + 5, s.cut(r[0], left - 16), { anchor: 'end', weight: dim ? 400 : 600, color: dim ? 'var(--soft)' : 'var(--ink)' }))
      s.mark(r[0], `${r[0]}: ${s.num(a[k])} → ${s.num(b[k])}`, `<defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${r1(p)}" x2="${r1(q)}" y1="0" y2="0"><stop offset="0" style="stop-color:var(--rest)"/><stop offset="1" style="stop-color:${c}"/></linearGradient></defs>`
        + `<rect x="${r1(Math.min(p, q))}" y="${r1(y - 4)}" width="${r1(Math.abs(p - q))}" height="8" style="fill:url(#${id})"/>` + dot(p, y, 6.5, 'var(--rest-deep)') + dot(q, y, 8.5, c)
        + s.text(p + (up ? -13 : 13), y + 5, s.num(a[k]), { size: 13, anchor: up ? 'end' : 'start', color: 'var(--soft)', halo: true }) + s.text(q + (up ? 14 : -14), y + 5, s.num(b[k]), { size: 14, weight: 700, anchor: up ? 'start' : 'end', halo: true }), [q, y - 9])
    })
    return top + row * s.rows.length + 4
  },

  scatter(s) {
    s.need(3, 'Tokyo,14,22')
    const X = s.col(1), Y = s.col(2), sized = s.head.length > 3 && s.rows.every((r) => number(r[3]) != null && !Number.isNaN(number(r[3]))), Z = sized ? s.col(3) : null
    const g = s.head.length > (sized ? 4 : 3) ? s.rows.map((r) => r[sized ? 4 : 3] ?? '') : null, groups = g ? [...new Set(g)] : []
    const top = groups.length > 1 ? s.legend(groups.map((name, i) => ({ name, color: s.focus.length ? s.color(name) : `var(--c${i + 1})` }))) + 4 : 4
    const h = s.asked || (s.wide ? 380 : 340), foot = h - 42, size = d3().scaleSqrt([0, Z ? Math.max(...Z) : 1], [0, s.wide ? 34 : 24]), pad = Z ? 0.12 : 0.05
    const range = (v) => { const [p, q] = extent(v, false), d = (q - p) * pad; return [p === 0 ? 0 : p - d, q + d] }
    const y = d3().scaleLinear(range(Y), [foot, top + 30]), left = s.grid(y, s.w), x = d3().scaleLinear(range(X), [left + (Z ? 8 : 4), s.w - 8])
    s.add(s.text(0, top + 12, `↑ ${s.head[2]}`, { size: 13, weight: 600, color: 'var(--soft)' }), s.text(s.w, h - 4, `${s.head[1]} →`, { size: 13, weight: 600, anchor: 'end', color: 'var(--soft)' }))
    for (const t of x.ticks(s.wide ? 6 : 4)) s.add(s.text(x(t), foot + 18, s.num(t, true, ''), { size: 12, anchor: 'middle', color: 'var(--soft)' }))
    const order = d3().range(s.rows.length).sort((p, q) => (Z ? Z[q] - Z[p] : 0) || s.dim(s.names[q]) - s.dim(s.names[p])), spots = []
    for (const k of order) {
      const r = Z ? size(Z[k]) : 6, name = s.names[k], c = s.focus.length ? (s.dim(name) && s.dim(g?.[k]) ? 'var(--rest)' : s.color(s.dim(name) ? g[k] : name)) : `var(--c${g ? groups.indexOf(g[k]) + 1 : 1})`
      spots.push({ k, r, px: x(X[k]), py: y(Y[k]), quiet: c === 'var(--rest)' })
      s.mark(name, `${name}: ${s.head[1]} ${s.num(X[k])}, ${s.head[2]} ${s.num(Y[k])}${Z ? `, ${s.head[3]} ${s.num(Z[k])}` : ''}`, `<circle cx="${r1(x(X[k]))}" cy="${r1(y(Y[k]))}" r="${r1(r)}" class="bubble" style="fill:${c};stroke:${c}"/>${r < 11 ? hit(x(X[k]), y(Y[k])) : ''}`, [x(X[k]), y(Y[k]) - r])
    }
    for (const { r, px, py } of spots) s.busy.push([px - r * 0.8, py - r * 0.8, r * 1.6, r * 1.6])
    // Names go where they cover nothing; the ones asked for first, then the largest.
    for (const { k, r, px, py, quiet } of [...spots].sort((p, q) => p.quiet - q.quiet || q.r - p.r)) {
      const name = s.names[k], w = s.width(name, 13, 600)
      if (quiet && s.rows.length > 24 && r < 13) continue
      if (r * 2 > w + 8) { s.add(s.text(px, py + 5, name, { size: 13, weight: 700, anchor: 'middle', color: 'var(--ink)', halo: true })); continue }
      const spot = [[px + r + 5, py + 5], [px - r - 5 - w, py + 5], [px - w / 2, py - r - 6], [px - w / 2, py + r + 16]].find(([tx, ty]) => tx >= 0 && tx + w <= s.w && ty > top + 24 && !s.covers([tx, ty - 12, w, 15]))
      if (spot) s.add(s.text(spot[0], spot[1], name, { size: 13, weight: quiet ? 400 : 600, color: quiet ? 'var(--soft)' : 'var(--ink)', halo: true }))
    }
    s.line = { y, x0: left, x1: s.w }
    return h
  },

  swarm(s) {
    s.need(2, 'Aya,14')
    const V = s.col(1), g = s.head.length > 2 ? s.rows.map((r) => r[2]) : null, groups = g ? [...new Set(g)] : ['']
    const left = g && s.wide ? Math.max(...groups.map((n) => s.width(n, 14, 600))) + 16 : 0, x = d3().scaleLinear(d3().extent(V), [left + 16, s.w - 16]).nice(5)
    const place = (own, r) => { // each in the nearest free spot to the middle line
      const put = [], gap = 2 * r + 1
      for (const k of own) {
        const px = x(V[k]), near = put.filter((o) => Math.abs(o.px - px) < gap)
        const d = [0, ...near.flatMap((o) => { const e = Math.sqrt(gap ** 2 - (o.px - px) ** 2); return [o.d + e, o.d - e] })].sort((p, q) => Math.abs(p) - Math.abs(q)).find((e) => near.every((o) => (o.px - px) ** 2 + (o.d - e) ** 2 >= gap ** 2 - 0.5))
        put.push({ px, d, k })
      }
      return { put, reach: Math.max(...put.map((o) => Math.abs(o.d))) + r }
    }
    const lanes = groups.map((name) => d3().range(V.length).filter((k) => !g || g[k] === name).sort((p, q) => V[p] - V[q])), over = g && !s.wide ? 44 : 28, most = s.asked || (s.wide ? 420 : 460)
    let r = 7, laid, h
    do laid = lanes.map((own) => place(own, r)), h = d3().sum(laid, (l) => 2 * l.reach + over + 10) + 24; while (h > most && (r -= 0.5) >= 2.5)
    for (const t of x.ticks(s.wide ? 6 : 4)) s.add(`<line x1="${r1(x(t))}" x2="${r1(x(t))}" y1="0" y2="${r1(h - 22)}" class="grid"/>`, s.text(x(t), h - 5, s.num(t, true), { size: 12, anchor: 'middle', color: 'var(--soft)' }))
    let y = 0
    laid.forEach(({ put, reach }, i) => {
      const mid = y + over + reach, m = d3().median(lanes[i], (k) => V[k])
      if (g) s.add(s.wide ? s.text(left - 16, mid + 5, groups[i], { anchor: 'end', weight: 600 }) : s.text(0, y + 15, groups[i], { weight: 700, halo: true }))
      for (const { px, d, k } of put) s.mark(s.names[k], `${s.names[k]}: ${s.num(V[k])}`, `<circle cx="${r1(px)}" cy="${r1(mid + d)}" r="${r}" style="fill:${s.focus.length ? s.color(s.names[k]) : `var(--c${i % 8 + 1})`}"/>`, [px, mid + d - r])
      s.add(`<line x1="${r1(x(m))}" x2="${r1(x(m))}" y1="${r1(mid - reach - 5)}" y2="${r1(mid + reach + 4)}" class="median"/>`, s.text(x(m), mid - reach - 10, s.num(m), { size: 14, weight: 700, anchor: 'middle', halo: true }))
      for (const { px, d, k } of put) if (s.focus.includes(s.names[k])) s.add(s.text(px, mid + d + r + 15, s.names[k], { size: 13, weight: 700, anchor: 'middle', halo: true }))
      y = mid + reach + 10
    })
    return h
  },

  histogram(s) {
    s.need(1, '14')
    const V = s.col(s.head.length > 1 ? 1 : 0), h = s.asked || (s.wide ? 280 : 240), foot = h - 24
    const bins = d3().bin().thresholds(Number(s.el.getAttribute('bins')) || Math.min(30, Math.max(8, Math.ceil(Math.sqrt(V.length) * 1.5))))(V), x = d3().scaleLinear([bins[0].x0, bins.at(-1).x1], [0, s.w]), y = d3().scaleLinear([0, d3().max(bins, (b) => b.length)], standing(s, foot, 34)), m = d3().median(V)
    for (const b of bins) s.solid.push({ name: `${b.x0}–${b.x1}`, box: [x(b.x0), y(b.length), x(b.x1) - x(b.x0), foot - y(b.length)] })
    for (const b of bins) s.mark(`${b.x0}–${b.x1}`, `${s.num(b.x0)} – ${s.num(b.x1)}: ${b.length}`, path(bar(x(b.x0) + 1, y(b.length), Math.max(1, x(b.x1) - x(b.x0) - 2), foot - y(b.length), 4, 'up'), `fill:${b.x0 <= m && m < b.x1 ? 'var(--c1)' : 'color-mix(in oklab, var(--c1) 45%, var(--paper))'}`), [(x(b.x0) + x(b.x1)) / 2, y(b.length)])
    s.add(`<line x1="0" x2="${s.w}" y1="${foot}" y2="${foot}" class="base"/>`, `<line x1="${r1(x(m))}" x2="${r1(x(m))}" y1="22" y2="${foot}" class="median"/>`, s.text(x(m), 15, s.num(m), { size: 15, weight: 700, anchor: 'middle' }))
    const t = x.ticks(s.wide ? 7 : 4)
    t.forEach((v) => s.add(s.text(Math.max(0, Math.min(s.w, x(v))), h - 6, s.num(v, true), { size: 12, anchor: x(v) < 14 ? 'start' : x(v) > s.w - 14 ? 'end' : 'middle', color: 'var(--soft)' })))
    return h
  },

  ridge(s) {
    s.need(2, 'January,14')
    const V = s.col(1), groups = [...new Set(s.names)], left = Math.min(s.w * 0.3, Math.max(...groups.map((n) => s.width(n, 14, 600))) + 14), [a, b] = d3().extent(V), pad = (b - a) * 0.12
    const step = s.asked ? (s.asked - 80) / groups.length : groups.length > 8 ? 36 : 46, lift = step * 2.1, h = lift + step * (groups.length - 1) + 30
    const x = d3().scaleLinear([a - pad, b + pad], [left, s.w]), at = d3().range(0, 121).map((i) => a - pad + ((b - a + 2 * pad) * i) / 120)
    const curves = groups.map((n) => { const v = V.filter((_, k) => s.names[k] === n); return { n, v, d: density(v, at, b - a), m: d3().median(v) } })
    const top = d3().max(curves, (c) => d3().max(c.d)), [lo, hi] = d3().extent(curves, (c) => c.m)
    for (const t of x.ticks(s.wide ? 6 : 4)) if (x(t) > left + 10 && x(t) < s.w - 10) s.add(`<line x1="${r1(x(t))}" x2="${r1(x(t))}" y1="${r1(lift * 0.5)}" y2="${h - 26}" class="grid"/>`, s.text(x(t), h - 6, s.num(t, true), { size: 12, anchor: 'middle', color: 'var(--soft)' }))
    curves.forEach((c, i) => {
      const y0 = lift + step * i - 4, p = s.focus.length ? 0 : 0.35 + (hi > lo ? (0.65 * (c.m - lo)) / (hi - lo) : 0.4), color = s.focus.length ? s.color(c.n) : shade(p), pts = c.d.map((d, k) => [x(at[k]), y0 - (d / top) * (lift - 8)]).filter((_, k) => c.d[k] > top * 0.015)
      s.mark(c.n, `${c.n}: ${s.num(c.m)}`, path(d3().area().x((q) => q[0]).y0(y0).y1((q) => q[1]).curve(d3().curveBasis)(pts), `fill:${color}`, 'ridge') + path(d3().line().curve(d3().curveBasis)(pts), 'stroke:var(--paper)', 'line'), [x(c.m), y0 - lift * 0.5])
      s.add(s.text(left - 14, y0 - 2, s.cut(c.n, left - 14), { anchor: 'end', weight: s.dim(c.n) ? 400 : 600, color: s.dim(c.n) ? 'var(--soft)' : 'var(--ink)' }))
    })
    return h
  },

  /** A box for the middle half, whiskers, dots far out; as a violin, the whole shape around a thin box. Standing where the names fit under it, else lying. */
  box(s, violin = false) {
    s.need(2, 'Tokyo,14')
    const V = s.col(1), names = [...new Set(s.names)], [a, b] = d3().extent(V), pad = (b - a || 1) * 0.06, ja = s.lang === 'ja'
    const groups = names.map((n) => {
      const v = V.filter((_, k) => s.names[k] === n).sort((p, q) => p - q), [q1, m, q3] = [0.25, 0.5, 0.75].map((p) => d3().quantileSorted(v, p)), far = 1.5 * (q3 - q1), inside = v.filter((x) => x >= q1 - far && x <= q3 + far)
      return { n, v, q1, m, q3, lo: inside[0], hi: inside.at(-1), out: v.filter((x) => x < q1 - far || x > q3 + far) }
    })
    const few = groups.filter((g) => g.v.length < 5)
    if (few.length) s.told.push(`${few.map((g) => `"${g.n}"`).join(', ')} has fewer than 5 numbers, too few for this shape, so they are drawn as dots. type="swarm" does that for all`)
    const wide = Math.max(...names.map((n) => s.width(n, 14, 600))), h = s.asked || 0, scale = d3().scaleLinear([a >= 0 ? Math.max(0, a - pad) : a - pad, b + pad], [0, 1]), size = (step) => Math.min(violin ? 62 : 34, step * (violin ? 0.46 : 0.3))
    // The median is written at the right of its shape: standing, it must end before the next one and before the edge.
    const reach = (step) => (violin ? 9 : size(step) + 6) + Math.max(...groups.map((g) => s.width(s.num(g.m), 14, 700))), tight = (s.w - 50) / names.length, stands = tight > Math.max(wide + 12, 56) && reach(tight) + size(tight) + 2 < tight
    let P, step, first, end
    if (stands) {
      end = h || (s.wide ? 380 : 340)
      const y = scale.copy().range([end - 56, 10]), left = s.grid(y, s.w)
      step = Math.min(170, (s.w - left) / names.length)
      step = Math.min(step, (s.w - left - Math.max(0, reach(step) - step / 2)) / names.length)
      first = left + Math.max(0, Math.min((s.w - left - step * names.length) / 2, s.w - left - step * (names.length - 0.5) - reach(step))) + step / 2
      P = (v, c) => [c, y(v)]
      s.line = { y, x0: left, x1: s.w }
    } else {
      const left = Math.min(s.w * 0.34, wide + 16), x = scale.copy().range([left, s.w - 6])
      step = h ? (h - 52) / names.length : violin ? 74 : 60
      end = step * names.length + 50
      first = step / 2
      for (const t of x.ticks(s.wide ? 6 : 4)) s.add(`<line x1="${r1(x(t))}" x2="${r1(x(t))}" y1="0" y2="${r1(end - 46)}" class="grid"/>`, s.text(x(t), end - 30, s.num(t, true), { size: 12, anchor: x(t) > s.w - 16 ? 'end' : 'middle', color: 'var(--soft)' }))
      P = (v, c) => [x(v), c]
      s.line = { x, y0: 0, y1: end - 46 }
    }
    const [lo, hi] = d3().extent(groups, (g) => g.m), half = size(step), at = d3().range(0, 81), shape = violin && groups.map((g) => { const t = at.map((i) => g.v[0] + ((g.v.at(-1) - g.v[0]) * i) / 80); return { t, d: density(g.v, t, b - a) } })
    const top = violin && d3().max(shape, (g) => d3().max(g.d)), line = (p, q, style, cls = '') => path(`M${p.map(r1).join(' ')}L${q.map(r1).join(' ')}`, style, cls), rect = (p, q, w, c, style, r) => { const [x0, y0] = P(p, c - w), [x1, y1] = P(q, c + w); return `<rect x="${r1(Math.min(x0, x1))}" y="${r1(Math.min(y0, y1))}" width="${r1(Math.max(1, Math.abs(x1 - x0)))}" height="${r1(Math.max(1, Math.abs(y1 - y0)))}" rx="${r}" style="${style}"/>` }
    groups.forEach((g, i) => {
      const c = first + step * i, dim = s.dim(g.n), color = s.focus.length ? s.color(g.n) : shade(0.4 + (hi > lo ? (0.45 * (g.m - lo)) / (hi - lo) : 0.2)), near = P(g.m, c)
      let inner
      if (g.v.length < 5) inner = g.v.map((v) => { const [x, y] = P(v, c); return `<circle cx="${r1(x)}" cy="${r1(y)}" r="4" style="fill:${color}"/>` }).join('') + line(P(g.m, c - half * 0.5), P(g.m, c + half * 0.5), `stroke:${color}`, 'line thinner')
      else if (violin) {
        const side = (e) => shape[i].t.map((t, k) => P(t, c + (e * shape[i].d[k] * half) / top)), pts = [...side(-1), ...side(1).reverse()]
        inner = path(`M${pts.map((p) => p.map(r1).join(' ')).join('L')}Z`, `fill:${color}`) + rect(g.q1, g.q3, 4, c, 'fill:var(--ink)', 3) + `<circle cx="${r1(near[0])}" cy="${r1(near[1])}" r="4.5" style="fill:var(--paper)"/>`
      } else {
        inner = line(P(g.lo, c), P(g.q1, c), `stroke:${color}`, 'line thinner') + line(P(g.q3, c), P(g.hi, c), `stroke:${color}`, 'line thinner') + [g.lo, g.hi].map((v) => line(P(v, c - half * 0.4), P(v, c + half * 0.4), `stroke:${color}`, 'line thinner')).join('') + rect(g.q1, g.q3, half, c, `fill:${color}`, 5) + line(P(g.m, c - half), P(g.m, c + half), 'stroke:var(--paper)', 'line')
      }
      s.mark(g.n, `${g.n}: ${s.num(g.m)} (${s.num(g.q1)}–${s.num(g.q3)})`, inner, P(g.q3, c))
      for (const v of g.out) {
        const [x, y] = P(v, c), k = s.rows.findIndex((r, j) => s.names[j] === g.n && V[j] === v)
        if (!violin) s.mark(`${g.n}, ${s.rows[k][2] ?? s.num(v)}`, `${g.n}: ${s.rows[k][2] ? `${s.rows[k][2]} ` : ''}${s.num(v)}`, `<circle cx="${r1(x)}" cy="${r1(y)}" r="4" class="far" style="stroke:${color}"/>${hit(x, y, 9)}`, [x, y])
      }
      s.top.push(stands ? s.text(c + (violin ? 9 : half + 6), near[1] + 5, s.num(g.m), { size: 14, weight: 700, halo: true, color: dim ? 'var(--soft)' : 'var(--ink)' }) : s.text(near[0], c - (violin ? 10 : half + 6), s.num(g.m), { size: 14, weight: 700, anchor: 'middle', halo: true, color: dim ? 'var(--soft)' : 'var(--ink)' }),
        stands ? s.text(c, end - 32, g.n, { weight: dim ? 400 : 600, anchor: 'middle', color: dim ? 'var(--soft)' : 'var(--ink)' }) : s.text(0, c + 5, s.cut(g.n, Math.min(s.w * 0.34, wide + 16) - 12), { weight: dim ? 400 : 600, color: dim ? 'var(--soft)' : 'var(--ink)' }))
    })
    s.add(s.text(0, end - 4, violin ? (ja ? '太い所ほど多い。中の棒は真ん中の半分、丸は中央値' : 'wider: more of them; bar inside: middle half; dot: median') : ja ? '箱は真ん中の半分、線は中央値、丸は外れ値' : 'box: middle half; line: median; circles: far out', { size: 12, color: 'var(--soft)' }))
    return end + 2
  },
  violin: (s) => TYPES.box(s, true),

  error(s) {
    s.need(3, 'Tokyo,14,2')
    const M = s.col(1), pair = s.head.length > 3, A = s.col(2), lo = pair ? A : M.map((m, k) => m - Math.abs(A[k])), hi = pair ? s.col(3) : M.map((m, k) => m + Math.abs(A[k]))
    M.forEach((m, k) => { if (!(lo[k] <= m && m <= hi[k])) s.fail(`in the row "${s.names[k]}", ${m} is not between ${lo[k]} and ${hi[k]}. Write name,mean,low,high or name,mean,plus-minus`) })
    if (!s.el.getAttribute('sub')) s.told.push('say in sub="…" what the range is (95% interval, standard deviation, standard error), and of how many')
    const left = Math.min(s.w * 0.36, Math.max(...s.names.map((n) => s.width(n, 14, 600))) + 16), row = s.asked ? (s.asked - 26) / s.rows.length : 52, foot = row * s.rows.length, limit = number(s.el.getAttribute('line')?.trim().split(/\s/)[0]), [a, b] = d3().extent([...lo, ...hi, ...(Number.isFinite(limit) ? [limit] : [])]), pad = (b - a || 1) * 0.07
    const x = d3().scaleLinear([a - pad, b + pad], [left, s.w])
    for (const t of x.ticks(s.wide ? 6 : 4)) if (x(t) < s.w - 8) s.add(`<line x1="${r1(x(t))}" x2="${r1(x(t))}" y1="0" y2="${r1(foot)}" class="grid"/>`, s.text(x(t), foot + 18, s.num(t, true), { size: 12, anchor: 'middle', color: 'var(--soft)' }))
    s.rows.forEach((r, k) => {
      const y = row * (k + 0.5) + 5, dim = s.dim(r[0]), c = s.focus.length ? (dim ? 'var(--rest-deep)' : s.color(r[0])) : 'var(--c1)', [p, q] = [x(lo[k]), x(hi[k])]
      s.mark(r[0], `${r[0]}: ${s.num(M[k])} (${s.num(lo[k])} – ${s.num(hi[k])})`, `<rect x="${r1(p)}" y="${r1(y - 7)}" width="${r1(Math.max(1, q - p))}" height="14" rx="7" class="band" style="fill:${c}"/>` + path(`M${r1(p)} ${r1(y - 7)}v14M${r1(q)} ${r1(y - 7)}v14M${r1(p)} ${r1(y)}H${r1(q)}`, `stroke:${c}`, 'line thinner') + dot(x(M[k]), y, 7.5, c), [x(M[k]), y - 9])
      s.top.push(s.text(left - 16, y + 5, s.cut(r[0], left - 16), { anchor: 'end', weight: dim ? 400 : 600, color: dim ? 'var(--soft)' : 'var(--ink)' }), s.text(x(M[k]), y - 13, s.num(M[k]), { size: 14, weight: 700, anchor: 'middle', halo: true, color: dim ? 'var(--soft)' : 'var(--ink)' }))
      s.tags.set(r[0], s.words.at(-1))
      s.solid.push({ name: r[0], row: k, box: [p, y - 7, q - p, 14] })
    })
    s.line = { x, y0: 0, y1: foot }
    return foot + 24
  },

  /** Against at the left, in favour at the right, what is neither across the middle. */
  diverge(s) {
    s.need(3, 'Tokyo,14,8,3')
    const many = s.series(), n = many.length, side = Math.floor(n / 2), odd = n % 2, share = s.el.hasAttribute('share')
    const tone = (j) => { const d = j < side ? side - j : j - side - odd + 1, c = j < side ? 'var(--down)' : 'var(--up)'; return odd && j === side ? 'var(--rest)' : d === side ? c : `color-mix(in oklab, ${c} ${r1(40 + (60 * d) / side)}%, var(--paper))` }
    const ink = (j) => (j === 0 ? 'var(--on-down)' : j === n - 1 ? 'var(--on-up)' : 'var(--ink)')
    const parts = s.rows.map((_, k) => many.map((m) => m.values[k] ?? 0)), pct = parts.map((v) => (share ? percents(v) : v)), say = (v) => (share ? `${v}%` : s.num(v))
    if (parts.flat().some((v) => v < 0)) s.fail('all numbers must be positive; the first columns go to the left by themselves')
    const west = pct.map((v) => d3().sum(v.slice(0, side))), east = pct.map((v) => d3().sum(v.slice(side + odd))), mid = pct.map((v) => (odd ? v[side] / 2 : 0))
    const above = !s.wide, head = above ? 20 : 0 // on a phone the names stand over the bars, which need the width
    const left = above ? 0 : Math.min(s.w * 0.32, Math.max(...s.names.map((m) => s.width(m, 14, 600))) + 12), room = Math.max(...[...west, ...east].map((v) => s.width(say(v), 14, 700))) + 9
    let y = s.legend(many.map((m, j) => ({ name: m.name, color: tone(j) }))) + 6
    const x = d3().scaleLinear([-Math.max(...west.map((v, k) => v + mid[k])), Math.max(...east.map((v, k) => v + mid[k]))], [left + room, s.w - room]), row = s.asked ? s.share(s.asked - y, 24 + head) : 46 + head, thick = Math.min(32, (row - head) * 0.7), from = y
    s.lying = true
    s.add(`<line x1="${r1(x(0))}" x2="${r1(x(0))}" y1="${from}" y2="${r1(y + row * s.rows.length + s.rows.reduce((sum, _, k) => sum + s.spare(k, false), 0))}" class="base"/>`)
    s.rows.forEach((r, k) => {
      let at = -west[k] - mid[k]
      y += s.spare(k, false)
      const mid0 = y + head + (row - head) / 2, base = mid0 + 5
      s.add(s.text(0, above ? y + 16 : base, s.cut(r[0], above ? s.w / 2 : left - 12), { weight: 600, halo: true }))
      s.add(s.text(x(at) - 7, base, say(west[k]), { weight: 700, anchor: 'end' }), s.text(x(east[k] + mid[k]) + 7, base, say(east[k]), { weight: 700 }))
      many.forEach((m, j) => {
        const v = pct[k][j], w = x(at + v) - x(at)
        if (v) s.mark(`${r[0]}, ${m.name}`, `${r[0]}, ${m.name}: ${s.num(parts[k][j])}${share ? ` (${v}%)` : ''}`, `<rect x="${r1(x(at) + 1)}" y="${r1(mid0 - thick / 2)}" width="${r1(Math.max(1, w - 2))}" height="${r1(thick)}" rx="3" style="fill:${tone(j)}"/>` + (side > 1 && w > s.width(say(v), 12) + 6 ? s.text(x(at) + w / 2, base - 1, say(v), { size: 12, anchor: 'middle', color: ink(j) }) : ''), [x(at) + w / 2, mid0 - thick / 2])
        if (v) s.solid.push({ name: `${r[0]}, ${m.name}`, row: k, box: [x(at), mid0 - thick / 2, w, thick] })
        at += v
      })
      y += row
    })
    if (side < 2) return y + 2
    s.add(s.text(0, y + 18, s.lang === 'ja' ? `両端の数字は、左 ${side} つの合計と右 ${side} つの合計` : `at the ends: the ${side} on the left together, the ${side} on the right together`, { size: 12, color: 'var(--soft)' }))
    return y + 24
  },

  heat(s) {
    s.need(3, 'Mon,14,8,3')
    const many = s.series(), all = many.flatMap((m) => m.values).filter((v) => v != null), [a, b] = d3().extent(all), left = Math.min(s.w * 0.3, Math.max(...s.names.map((n) => s.width(n, 13, 600))) + 12)
    const cw = (s.w - left) / many.length, ch = s.asked ? (s.asked - 24) / s.rows.length : Math.max(24, Math.min(44, cw)), show = cw > Math.max(...all.map((v) => s.width(s.num(v, true), 12))) + 6 && ch > 22
    s.under(many.map((m) => m.name), (i) => left + cw * (i + 0.5), 14, 'middle')
    s.rows.forEach((r, k) => {
      s.add(s.text(left - 12, 24 + ch * (k + 0.5) + 5, s.cut(r[0], left - 12, 13), { size: 13, weight: 600, anchor: 'end' }))
      many.forEach((m, j) => {
        const v = m.values[k], p = v == null ? 0 : (v - a) / (b - a || 1), x = left + cw * j, y = 24 + ch * k
        s.mark(`${r[0]}, ${m.name}`, `${r[0]}, ${m.name}: ${v == null ? '–' : s.num(v)}`, `<rect x="${r1(x + 1)}" y="${r1(y + 1)}" width="${r1(cw - 2)}" height="${r1(ch - 2)}" rx="${Math.min(5, cw / 6)}" style="fill:${v == null ? 'var(--ground)' : shade(p)}"/>` + (show && v != null ? s.text(x + cw / 2, y + ch / 2 + 4, s.num(v, true), { size: 12, weight: p > 0.85 ? 700 : 400, anchor: 'middle', color: onShade(p) }) : ''), [x + cw / 2, y + 2])
      })
    })
    return show ? 24 + ch * s.rows.length + 2 : s.scale(a, b, 24 + ch * s.rows.length + 20)
  },

  calendar(s) {
    s.need(2, '2026-04-01,14')
    const V = s.col(1), days = s.names.map((n) => new Date(`${n}T00:00:00Z`))
    if (days.some((d) => Number.isNaN(+d))) s.fail('the first column must be days like 2026-04-01')
    const day = 864e5, monday = (d) => +d - ((d.getUTCDay() + 6) % 7) * day, first = Math.min(...days.map(monday)), weeks = (Math.max(...days.map(monday)) - first) / (7 * day) + 1
    const perRow = Math.max(1, Math.min(weeks, Math.floor((s.w - 34) / 10.4))), rows = Math.ceil(weeks / perRow), even = Math.ceil(weeks / rows), size = Math.min(26, (s.w - 34) / even), band = size * 7 + 30, [a, b] = [Math.min(0, ...V), Math.max(...V)]
    const names = d3().range(7).map((i) => new Intl.DateTimeFormat(s.lang, { weekday: 'short', timeZone: 'UTC' }).format(first + i * day)), month = new Intl.DateTimeFormat(s.lang, { month: 'short', timeZone: 'UTC' })
    for (let r = 0; r < rows; r++) for (const i of [0, 2, 4]) s.add(s.text(0, r * band + 20 + size * (i + 0.5) + 4, names[i], { size: 12, color: 'var(--soft)' }))
    let was = -1
    days.forEach((d, k) => {
      const w = Math.round((monday(d) - first) / (7 * day)), row = Math.floor(w / even), x = 34 + (w % even) * size, y = row * band + 20 + ((d.getUTCDay() + 6) % 7) * size, p = (V[k] - a) / (b - a || 1)
      if (d.getUTCMonth() !== was && x + s.width(month.format(d), 12) < s.w + 4) s.add(s.text(x, row * band + 13, month.format(d), { size: 12, weight: 600, color: 'var(--soft)' })), (was = d.getUTCMonth())
      s.mark(s.names[k], `${s.names[k]}: ${s.num(V[k])}`, `<rect x="${r1(x + 1)}" y="${r1(y + 1)}" width="${r1(size - 2)}" height="${r1(size - 2)}" rx="${r1(size / 5)}" style="fill:${shade(p)}"/>`, [x + size / 2, y])
    })
    return s.scale(a, b, rows * band + 10)
  },

  sankey(s) {
    s.need(3, 'Search,Order,14')
    const V = s.col(2), nodes = [...new Set(s.rows.flatMap((r) => [r[0], r[1]]))].map((name) => ({ name })), at = (n) => nodes.findIndex((m) => m.name === n)
    const h = s.asked || Math.max(300, nodes.length * 34), ends = new Set(s.rows.map((r) => r[0])), pad = Math.min(s.w * 0.3, Math.max(...nodes.filter((n) => !ends.has(n.name)).map((n) => Math.max(s.width(n.name, 14, 600), s.width(s.num(d3().sum(s.rows, (r, k) => (r[1] === n.name ? V[k] : 0))), 13)))) + 12)
    let graph
    try {
      graph = d3().sankey().nodeWidth(12).nodePadding(22).nodeSort(null).extent([[0, 8], [s.w - pad, h - 8]])({ nodes, links: s.rows.map((r, k) => ({ source: at(r[0]), target: at(r[1]), value: V[k] })) })
    } catch { s.fail('the flows go round in a circle') }
    const hue = new Map()
    graph.nodes.forEach((n, i) => hue.set(n, s.focus.length ? s.color(n.name) : `var(--c${(i % 8) + 1})`))
    graph.links.forEach((l, k) => {
      const id = `s${Math.random().toString(36).slice(2, 8)}`, lit = !s.focus.length || s.focus.includes(l.source.name) || s.focus.includes(l.target.name), c = s.focus.length ? (lit ? s.color(s.focus.includes(l.target.name) ? l.target.name : l.source.name) : 'var(--rest)') : null
      s.mark(`${l.source.name} → ${l.target.name}`, `${l.source.name} → ${l.target.name}: ${s.num(V[k])}`, `<defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${r1(l.source.x1)}" x2="${r1(l.target.x0)}"><stop offset="0" style="stop-color:${c ?? hue.get(l.source)}"/><stop offset="1" style="stop-color:${c ?? hue.get(l.target)}"/></linearGradient></defs>` + path(d3().sankeyLinkHorizontal()(l), `stroke:url(#${id});stroke-width:${r1(Math.max(1.5, l.width))}`, lit ? 'flow' : 'flow pale'), [(l.source.x1 + l.target.x0) / 2, (l.y0 + l.y1) / 2])
    })
    for (const n of graph.nodes) {
      const mid = (n.y0 + n.y1) / 2, room = Math.min(s.w, ...graph.nodes.filter((o) => o.x0 > n.x1 && o.y0 < mid + 20 && o.y1 > mid - 16).map((o) => o.x0 - 6)) - n.x1 - 8
      s.mark(n.name, `${n.name}: ${s.num(n.value)}`, `<rect x="${r1(n.x0)}" y="${r1(n.y0)}" width="12" height="${r1(Math.max(2, n.y1 - n.y0))}" rx="3" style="fill:${hue.get(n)}"/>` + s.text(n.x1 + 8, mid - 1, s.cut(n.name, room), { weight: 600, halo: true }) + s.text(n.x1 + 8, mid + 15, s.num(n.value), { size: 13, color: 'var(--soft)', halo: true }), [n.x0 + 6, n.y0])
    }
    return h
  },

  treemap(s) {
    s.need(2, 'Rice,14')
    const deep = s.head.length > 2, V = s.col(deep ? 2 : 1), h = s.asked || (s.wide ? 380 : 420), groups = deep ? [...new Set(s.names)] : null
    const leaf = (r, k) => ({ name: r[deep ? 1 : 0], value: V[k], k }), tree = { children: deep ? groups.map((g) => ({ name: g, children: s.rows.map(leaf).filter((_, k) => s.names[k] === g) })) : s.rows.map(leaf) }
    const root = d3().treemap().size([s.w, h]).paddingInner(3).paddingTop((d) => (d.depth === 1 && deep ? 24 : 0)).round(true)(d3().hierarchy(tree).sum((d) => d.value).sort((p, q) => q.value - p.value)), max = d3().max(V), below = []
    if (deep) for (const g of root.children) s.add(s.text(g.x0 + 2, g.y0 + 16, s.cut(g.data.name, g.x1 - g.x0 - 4), { weight: 700 }))
    for (const n of root.leaves()) {
      const w = n.x1 - n.x0, hh = n.y1 - n.y0, p = 0.35 + 0.65 * Math.sqrt(n.value / max), i = deep ? groups.indexOf(n.parent.data.name) : 0, c = s.focus.length ? s.color(n.data.name) : deep ? `color-mix(in oklab, var(--c${(i % 8) + 1}) ${r1(60 + 40 * Math.sqrt(n.value / max))}%, var(--paper))` : shade(p), ink = s.dim(n.data.name) ? 'var(--ink)' : deep && !s.focus.length ? `var(--on-c${(i % 8) + 1}, #fff)` : s.focus.length ? '#fff' : onShade(p)
      const size = Math.max(13, Math.min(30, Math.sqrt(w * hh) / 6)), fits = hh > 24 && s.width(n.data.name, 14, 600) < w - 14, valued = fits && hh > 34 + size && s.width(s.num(n.value), size, 700) < w - 16
      if (!valued) below.push({ name: `${n.data.name} ${s.num(n.value)}`, color: c })
      s.mark(n.data.name, `${n.data.name}: ${s.num(n.value)}`, `<rect x="${n.x0}" y="${n.y0}" width="${w}" height="${hh}" rx="5" style="fill:${c}"/>` + (fits ? s.text(n.x0 + 9, n.y0 + 20, n.data.name, { weight: 600, color: ink }) + (valued ? s.text(n.x0 + 9, n.y0 + 24 + size, s.num(n.value), { size: Math.round(size), weight: 700, color: ink }) : '') : ''), [(n.x0 + n.x1) / 2, n.y0])
    }
    return below.length ? s.legend(below, 0, h + 22) : h
  },

  stream(s) {
    s.need(3, '2026-01,14,8,3')
    const many = s.series(), h = s.asked || (s.wide ? 340 : 300), x = along(s.names, 0, s.w)
    const layers = d3().stack().keys(d3().range(many.length)).value((_, j) => 0).offset(d3().stackOffsetWiggle).order(d3().stackOrderInsideOut).value((k, j) => many[j].values[k] ?? 0)(d3().range(s.rows.length))
    const y = d3().scaleLinear([d3().min(layers, (l) => d3().min(l, (p) => p[0])), d3().max(layers, (l) => d3().max(l, (p) => p[1]))], [h - 28, 6])
    for (const i of d3().range(s.rows.length)) if (s.rows.length < 16 || i % Math.ceil(s.rows.length / 12) === 0) s.add(`<line x1="${r1(x(i))}" x2="${r1(x(i))}" y1="0" y2="${h - 22}" class="grid"/>`)
    for (const l of layers) {
      const m = many[l.key], c = s.color(m.name, m.i), widest = d3().maxIndex(l, (p, k) => (k && k < l.length - 1 ? p[1] - p[0] : -1)), w = s.width(m.name, 15, 700), tall = y(l[widest][0]) - y(l[widest][1])
      const px = Math.max(w / 2 + 4, Math.min(s.w - w / 2 - 4, x(widest))), py = y((l[widest][0] + l[widest][1]) / 2)
      s.mark(m.name, `${m.name}: ${s.num(d3().sum(m.values))}`, path(d3().area((_, k) => x(k), (p) => y(p[0]), (p) => y(p[1])).curve(d3().curveBasis)(l), `fill:${c}`, 'layer') + (tall > 24 ? s.text(px, py + 5, m.name, { size: 15, weight: 700, anchor: 'middle', color: s.dim(m.name) ? 'var(--ink)' : `var(--on-c${(s.focus.length ? s.focus.indexOf(m.name) : m.i) % 8 + 1}, #fff)` }) : ''), [px, y(l[widest][1])])
      if (tall <= 24) s.small = [...(s.small ?? []), { name: m.name, color: c }]
    }
    s.under(s.names, x, h - 6)
    if (s.small) return s.legend(s.small, 0, h + 14)
    return h
  },

  waffle(s) {
    s.need(2, 'Yes,62')
    const V = s.col(1), n = percents(V)
    const side = Math.min(s.asked || 280, s.wide ? s.w * 0.5 : s.w * 0.72), c = side / 10, big = s.wide
    let i = 0
    V.forEach((v, k) => {
      const cells = d3().range(n[k]).map(() => { const q = i++; return `<rect x="${r1((q % 10) * c + 1.5)}" y="${r1(Math.floor(q / 10) * c + 1.5)}" width="${r1(c - 3)}" height="${r1(c - 3)}" rx="${r1(c / 5)}"/>` })
      const color = part(s, k), x = big ? side + 32 : 0, y = big ? 26 + k * Math.min(58, side / V.length) : side + 30 + k * 34
      s.mark(s.names[k], `${s.names[k]}: ${s.num(v)} (${n[k]}%)`, `<g style="fill:${color}">${cells.join('')}</g><rect x="${x}" y="${r1(y - 19)}" width="5" height="${big ? 38 : 24}" rx="2.5" style="fill:${color}"/>` + s.text(x + 14, y, `${n[k]}%`, { size: big ? 24 : 18, weight: 700, color: s.dim(s.names[k]) ? 'var(--soft)' : 'var(--ink)' }) + (big ? s.text(x + 14, y + 18, s.names[k], { color: 'var(--soft)' }) : s.text(x + 66, y, s.names[k], { color: 'var(--soft)' })), [side, y])
    })
    return big ? Math.max(side, 26 + V.length * Math.min(58, side / V.length)) : side + 30 + V.length * 34 - 18
  },

  donut(s) {
    s.need(2, 'Yes,62')
    const V = s.col(1), n = percents(V), size = Math.min(s.asked || 300, s.wide ? s.w * 0.5 : s.w * 0.8), R = size / 2, cx = s.wide ? R : s.w / 2, first = s.focus.length ? Math.max(0, s.names.indexOf(s.focus[0])) : d3().maxIndex(V)
    const arcs = d3().pie().sort(null).padAngle(0.018)(V), arc = d3().arc().innerRadius(R * 0.68).outerRadius(R).cornerRadius(5)
    V.forEach((v, k) => {
      const color = part(s, k), pct = `${n[k]}%`, row = 32, x = s.wide ? size + 36 : 0, y = s.wide ? R - ((V.length - 1) * row) / 2 + k * row + 5 : size + 34 + k * 28
      s.mark(s.names[k], `${s.names[k]}: ${s.num(v)} (${pct})`, `<path d="${arc(arcs[k])}" transform="translate(${r1(cx)} ${r1(R)})" style="fill:${color}"/><rect x="${x}" y="${r1(y - 11)}" width="12" height="12" rx="3.5" style="fill:${color}"/>` + s.text(x + 22, y, pct, { weight: 700, size: 15 }) + s.text(x + 68, y, s.names[k], { color: 'var(--soft)' }), [cx + arc.centroid(arcs[k])[0], R + arc.centroid(arcs[k])[1]])
    })
    s.add(s.text(cx, R + 10, `${n[first]}%`, { size: Math.round(R * 0.4), weight: 700, anchor: 'middle' }), s.text(cx, R + 10 + R * 0.2, s.cut(s.names[first], R * 1.2), { anchor: 'middle', color: 'var(--soft)' }))
    return s.wide ? size : size + 34 + V.length * 28 - 16
  },

  waterfall(s) {
    s.need(2, 'Rent,-14')
    const total = s.rows.map((r) => r[1].startsWith('=')), V = s.rows.map((r, k) => (total[k] ? number(r[1].slice(1)) : number(r[1]) ?? 0)), steps = []
    let run = 0
    V.forEach((v, k) => Number.isNaN(v) && s.fail(`"${s.rows[k][1]}" in the row "${s.names[k]}" is not a number; write "=" for a total`))
    s.rows.forEach((r, k) => {
      if (total[k] || k === 0) (run = total[k] && V[k] == null ? run : V[k]), steps.push([0, run])
      else steps.push([run, (run += V[k])])
    })
    const h = s.asked || (s.wide ? 320 : 280), foot = h - 26, step = s.w / s.rows.length, thick = Math.min(64, step * 0.68), lines = s.names.map((n) => s.width(n, 12)).some((w) => w > step - 4), tight = steps.some(([p, q]) => s.width(`+${s.num(q - p, true)}`, 14, 700) > step - 6), y = d3().scaleLinear(extent(steps.flat()), standing(s, foot, tight && s.unit ? 46 : 30))
    if (tight) s.add(s.text(0, 12, s.unit, { size: 12, color: 'var(--soft)' }))
    steps.forEach(([p, q], k) => {
      const whole = p === 0 && (total[k] || k === 0), up = q >= p, x = step * (k + 0.5) - thick / 2, top = y(Math.max(p, q)), hh = Math.max(2, Math.abs(y(p) - y(q))), c = whole ? 'var(--total)' : up ? 'var(--up)' : 'var(--down)'
      if (k < steps.length - 1) s.add(`<line x1="${r1(x + thick)}" x2="${r1(x + step)}" y1="${r1(y(q))}" y2="${r1(y(q))}" class="joint"/>`)
      s.mark(s.names[k], `${s.names[k]}: ${s.num(whole ? q : q - p)}`, `<rect x="${r1(x)}" y="${r1(top)}" width="${r1(thick)}" height="${r1(hh)}" rx="3" style="fill:${c}"/>` + s.text(x + thick / 2, top - 8, `${!whole && up ? '+' : ''}${s.num(whole ? q : q - p, true, tight ? '' : s.unit)}`, { size: 14, weight: 700, anchor: 'middle' }), [x + thick / 2, top - 22])
      s.tags.set(s.names[k], s.words.at(-1))
      s.solid.push({ name: s.names[k], row: k, box: [x, top, thick, hh] })
      s.add(s.text(x + thick / 2, h - (lines && k % 2 ? -8 : 6), s.cut(s.names[k], lines ? step * 1.8 : step, 12), { size: 12, anchor: 'middle', color: 'var(--soft)' }))
    })
    s.add(`<line x1="0" x2="${s.w}" y1="${r1(y(0))}" y2="${r1(y(0))}" class="base"/>`)
    return h + (lines ? 14 : 0)
  },

  funnel(s) {
    s.need(2, 'Visits,1200')
    const V = s.col(1), n = V.length, h = s.asked || n * 62, row = h / n, left = Math.min(s.w * 0.34, Math.max(...s.names.map((m) => s.width(m, 14, 600))) + 16), side = 8, mid = left + (s.w - left - side) / 2, w = (v) => ((s.w - left - side) * v) / Math.max(...V)
    V.forEach((v, k) => {
      const y = row * k, a = w(v) / 2, b = w(V[k + 1] ?? v) / 2, p = n > 1 ? 1 - k / (n - 1) : 1, c = s.focus.length ? s.color(s.names[k]) : shade(0.4 + 0.6 * p)
      s.mark(s.names[k], `${s.names[k]}: ${s.num(v)}`, `<rect x="${r1(mid - a)}" y="${r1(y + 2)}" width="${r1(2 * a)}" height="${r1(row * 0.62)}" rx="5" style="fill:${c}"/>` + (k < n - 1 ? path(`M${r1(mid - a + 4)} ${r1(y + 2 + row * 0.62)}L${r1(mid + a - 4)} ${r1(y + 2 + row * 0.62)}L${r1(mid + b - 4)} ${r1(y + row + 2)}L${r1(mid - b + 4)} ${r1(y + row + 2)}z`, `fill:${c};opacity:.18`) : '')
        + s.text(left - 16, y + 2 + row * 0.31 + 5, s.cut(s.names[k], left - 16), { anchor: 'end', weight: 600 }) + (2 * a > s.width(s.num(v), 16, 700) + 16 ? s.text(mid, y + 2 + row * 0.31 + 6, s.num(v), { size: 16, weight: 700, anchor: 'middle', color: s.focus.length ? (s.dim(s.names[k]) ? 'var(--ink)' : '#fff') : onShade(0.4 + 0.6 * p) }) : s.text(mid + a + 8, y + 2 + row * 0.31 + 6, s.num(v), { size: 16, weight: 700 })), [mid + a, y + row * 0.31])
      if (k < n - 1) s.add(s.text(mid, y + row * 0.81 + 7, `${Math.round((V[k + 1] / v) * 100)}% ${s.lang === 'ja' ? 'が次へ' : 'go on'}`, { size: 13, weight: 600, anchor: 'middle', color: 'var(--soft)' }))
    })
    return h - row * 0.34
  },

  radar(s) {
    s.need(2, 'Speed,14,9')
    if (s.rows.length < 3) s.fail('needs at least three lines')
    const many = s.series(), top = many.length > 1 ? s.legend(many.map((m) => ({ name: m.name, color: s.color(m.name, m.i) }))) : 0, room = Math.max(...s.names.map((n) => s.width(n, 13, 600))) + 12, size = Math.min(s.asked || 380, s.w), R = Math.min((s.w - 2 * room) / 2, size / 2 - 26), cx = s.w / 2, cy = top + R + 28, max = Number(s.el.getAttribute('max')) || d3().max(many.flatMap((m) => m.values)), n = s.rows.length
    const at = (k, r) => [cx + Math.sin((2 * Math.PI * k) / n) * r, cy - Math.cos((2 * Math.PI * k) / n) * r], ring = (r) => `M${s.rows.map((_, k) => at(k, r).map(r1).join(' ')).join('L')}Z`
    for (const p of [0.25, 0.5, 0.75, 1]) s.add(path(ring(R * p), '', p === 1 ? 'base open' : 'grid open'))
    s.names.forEach((name, k) => { const [x, y] = at(k, R), [tx, ty] = at(k, R + 12), c = Math.sin((2 * Math.PI * k) / n); s.add(`<line x1="${cx}" y1="${r1(cy)}" x2="${r1(x)}" y2="${r1(y)}" class="grid"/>`, s.text(tx, ty + (Math.abs(c) < 0.1 ? (ty > cy ? 10 : 0) : 5), name, { size: 13, weight: 600, anchor: Math.abs(c) < 0.1 ? 'middle' : c > 0 ? 'start' : 'end' })) })
    for (const m of [...many].sort((p, q) => s.dim(q.name) - s.dim(p.name))) {
      const pts = m.values.map((v, k) => at(k, (R * (v ?? 0)) / max)), c = s.color(m.name, m.i)
      s.mark(m.name, `${m.name}: ${m.values.map((v, k) => `${s.names[k]} ${s.num(v ?? 0)}`).join(', ')}`, path(`M${pts.map((p) => p.map(r1).join(' ')).join('L')}Z`, `fill:${c};stroke:${c}`, 'web') + pts.map(([x, y]) => dot(x, y, 4, c)).join(''), pts[0])
      pts.forEach((p, k) => s.at.set(`${s.names[k]}, ${m.name}`, p))
    }
    return cy + R + 30
  },

  radial(s) {
    s.need(2, 'January,14')
    const V = s.col(1), n = V.length, size = Math.min(s.asked || 420, s.w), R = size / 2, cx = s.w / 2, inner = R * 0.3, r = d3().scaleRadial([0, d3().max(V)], [inner, R - 34]), a = (k) => (2 * Math.PI * k) / n, [lo, hi] = d3().extent(V)
    for (const t of r.ticks(3).slice(1)) s.add(`<circle cx="${r1(cx)}" cy="${r1(R)}" r="${r1(r(t))}" class="grid open"/>`)
    V.forEach((v, k) => {
      const mid = a(k + 0.5), out = r(v) + 19, name = s.names[k], tx = cx + Math.sin(mid) * out, ty = R - Math.cos(mid) * out, room = (2 * Math.PI * out) / n
      s.mark(name, `${name}: ${s.num(v)}`, `<path d="${d3().arc()({ innerRadius: inner, outerRadius: r(v), startAngle: a(k), endAngle: a(k + 1), padAngle: 0.02, padRadius: inner })}" transform="translate(${r1(cx)} ${r1(R)})" style="fill:${s.focus.length ? s.color(name) : shade(0.3 + (0.7 * (v - lo)) / (hi - lo || 1))}"/>` + (s.width(name, 12) < room * 1.6 ? s.text(tx, ty - 1, name, { size: 12, weight: 700, anchor: 'middle' }) + s.text(tx, ty + 13, s.num(v, true, ''), { size: 12, anchor: 'middle', color: 'var(--soft)' }) : ''), [cx + Math.sin(mid) * r(v), R - Math.cos(mid) * r(v)])
    })
    const best = d3().maxIndex(V)
    s.add(s.text(cx, R + 2, s.num(V[best], true), { size: Math.round(Math.max(16, inner * 0.42)), weight: 700, anchor: 'middle' }), s.text(cx, R + 20, s.names[best], { size: 13, anchor: 'middle', color: 'var(--soft)' }))
    return size
  },

  number(s) {
    s.need(2, '2026-01,14')
    const V = s.col(1), last = V.at(-1), diff = last - V[0], h = s.asked || 168, big = Math.min(76, (s.w * 0.8) / (s.width(s.num(last), 100, 800) / 100)), x = along(s.names, 0, s.w - 7), y = d3().scaleLinear(extent(V, false), [h - 30, 16 + big]), id = `n${Math.random().toString(36).slice(2, 8)}`
    s.mark(s.head[1], `${s.head[1]}: ${s.num(last)}`, `<defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" style="stop-color:var(--c1);stop-opacity:.4"/><stop offset="1" style="stop-color:var(--c1);stop-opacity:0"/></linearGradient></defs>`
      + path(d3().area((_, k) => x(k), h - 22, (v) => y(v)).curve(d3().curveMonotoneX)(V), `fill:url(#${id})`) + path(d3().line((_, k) => x(k), (v) => y(v)).curve(d3().curveMonotoneX)(V), 'stroke:var(--c1)', 'line') + dot(x(V.length - 1), y(last), 5.5, 'var(--c1)')
      + s.text(0, big * 0.8, s.num(last), { size: Math.round(big), weight: 800 }), [x(V.length - 1), y(last)])
    s.add(s.text(0, h - 4, s.dates(s.names).filter((_, k, a) => !k || k === a.length - 1).join(' → '), { size: 13, color: 'var(--soft)' }), s.text(s.w, h - 4, `${diff > 0 ? '+' : ''}${s.num(diff)}`, { size: 14, weight: 700, anchor: 'end' }))
    return h
  },

  multiples(s) {
    s.need(2, '2026-01,14,8')
    const many = s.series(), n = Math.min(many.length, Math.max(s.w < 400 ? 2 : 1, Math.floor(s.w / 190))), gap = 24, w = (s.w - gap * (n - 1)) / n, rows = Math.ceil(many.length / n), h = s.asked ? s.asked / rows - 16 : 128
    const y = d3().scaleLinear(extent(many.flatMap((m) => m.values)), [h - 20, 46])
    many.forEach((m, i) => {
      const x0 = (i % n) * (w + gap), top = Math.floor(i / n) * (h + 16), x = along(s.names, x0, x0 + w - 6), line = (v) => d3().line((_, k) => x(k), (q) => top + y(q)).defined((q) => q != null)(v), k = m.values.length - 1, c = s.focus.length ? s.color(m.name) : 'var(--c1)', id = `m${Math.random().toString(36).slice(2, 8)}`
      const others = many.filter((o) => o !== m).map((o) => path(line(o.values), '', 'line ghost')).join('')
      s.mark(m.name, `${m.name}: ${s.num(m.values[k] ?? 0)}`, `<rect x="${r1(x0)}" y="${r1(top)}" width="${r1(w)}" height="${h}" class="hit"/>${others}<defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" style="stop-color:${c};stop-opacity:.35"/><stop offset="1" style="stop-color:${c};stop-opacity:.02"/></linearGradient></defs>`
        + path(d3().area((_, j) => x(j), top + y(Math.max(0, y.domain()[0])), (q) => top + y(q)).defined((q) => q != null)(m.values), `fill:url(#${id})`) + path(line(m.values), `stroke:${c}`, 'line') + dot(x(k), top + y(m.values[k] ?? 0), 4, c)
        + s.text(x0, top + 15, s.cut(m.name, w - s.width(s.num(m.values[k] ?? 0, true), 15, 700) - 8), { weight: 600 }) + s.text(x0 + w, top + 15, s.num(m.values[k] ?? 0, true), { size: 15, weight: 700, anchor: 'end' }), [x(k), top + y(m.values[k] ?? 0)])
      s.add(`<line x1="${r1(x0)}" x2="${r1(x0 + w)}" y1="${r1(top + y(Math.max(0, y.domain()[0])))}" y2="${r1(top + y(Math.max(0, y.domain()[0])))}" class="base"/>`, s.text(x0, top + h - 4, s.dates(s.names)[0], { size: 12, color: 'var(--soft)' }), s.text(x0 + w, top + h - 4, s.dates(s.names).at(-1), { size: 12, anchor: 'end', color: 'var(--soft)' }))
    })
    return rows * (h + 16) - 12
  },
}
Sheet.prototype.covers = function (b) {
  return this.busy.some(([x, y, w, h]) => b[0] < x + w && x < b[0] + b[2] && b[1] < y + h && y < b[1] + b[3])
}

// ---------------------------------------------------------------- a limit across the chart, and words that point at one thing

function limit(s, h) {
  const spec = s.el.getAttribute('line')
  if (!spec) return
  const [, value, name = ''] = spec.trim().match(/^(\S+)\s*(.*)$/) ?? [], v = number(value)
  if (!s.line || Number.isNaN(v)) return s.fail(s.line ? `line="${spec}": start with a number, then its name` : `this type cannot show line="${spec}"`)
  const words = `${name} ${s.num(v)}`.trim()
  if (s.line.y) {
    const y = s.line.y(v)
    s.add(...gaps(s.line.x0, s.line.x1, s.words.filter(([, ty, , th]) => ty < y && ty + th > y).map(([tx, , tw]) => [tx - 3, tx + tw + 3])).map(([p, q]) => `<line x1="${r1(p)}" x2="${r1(q)}" y1="${r1(y)}" y2="${r1(y)}" class="limit"/>`), s.text(s.line.x1, y - 6, words, { size: 13, weight: 700, anchor: 'end', halo: true }))
  } else {
    const x = s.line.x(v), w = s.width(words, 13, 700), left = x + w / 2 > s.w ? s.w - w / 2 : x
    const rule = gaps(0, h, s.words.filter(([tx, , tw]) => tx - 3 < x && tx + tw + 3 > x).map(([, ty, , th]) => [ty, ty + th])).map(([p, q]) => `<line x1="${r1(x)}" x2="${r1(x)}" y1="${r1(p)}" y2="${r1(q)}" class="limit"/>`)
    s.add(...rule, s.text(left, h + 14, words, { size: 13, weight: 700, anchor: 'middle' }))
    return h + 20
  }
}

const touches = ([x, y, w, h], [u, v, tw, th], dx = 0, dy = 0) => x - dx < u + tw && u < x + w + dx && y - dy < v + th && v < y + h + dy
/** Where the line of a note leaves its words, on the way to the point. */
const leaves = ([x, y, w, h], [px, py]) => [py >= y && py <= y + h ? (px < x ? x - 4 : x + w + 4) : Math.max(x, Math.min(x + w, px)), py < y ? y - 1 : py > y + h ? y + h + 2 : y + h / 2]

/** Another place for a note that lies on a bar or a number: beside the number, or farther from the point. Undefined when there is none. */
function freePlace(s, h, own, w, hh, first) {
  const tag = s.tags.get(own.name)
  const others = s.solid.filter((o) => o !== own).map(({ row, box: [x, y, bw, bh] }) => (s.lying && row !== own.row ? [0, y, s.w, bh] : [x, y, bw, bh])) // beside the bar of another row, words would seem to be about that one
  const isFree = ({ b, at, ring }) => {
    if (b[0] < 0 || b[0] + w > s.w || b[1] < 0 || b[1] + hh > h || [...s.busy, ...others, own.box].some((o) => touches(b, o, 4, 2))) return false
    if (ring && s.busy.some((o) => touches([at[0] - 6, at[1] - 6, 12, 12], o))) return false
    const [sx, sy] = leaves(b, at), len = Math.hypot(sx - at[0], sy - at[1])
    const inWay = [...s.busy.filter((o) => ring || o !== tag), ...others, ...(ring ? [] : [own.box])]
    return d3().range(ring ? 7 : 1, len, 3).every((d) => !inWay.some((o) => touches([at[0] + ((sx - at[0]) * d) / len, at[1] + ((sy - at[1]) * d) / len, 0, 0], o, 3)))
  }
  if (isFree(first)) return first
  const [px, py] = first.at, found = []
  const inside = (x) => Math.max(0, Math.min(s.w - w, x))
  for (const d of [12, 20, 26, 44, 64, 90, 120, 160, 210, 270]) {
    for (const part of [0.5, 0.15, 0.85]) {
      for (const [at, ring] of [...(tag ? [[[tag[0] + tag[2] / 2, tag[1]], false]] : []), [[px, py], true]]) found.push({ at, ring, b: [inside(at[0] - w * part), at[1] - d - hh, w, hh] })
      const under = s.lying ? [px, py] : tag && [tag[0] + tag[2] / 2, tag[1] + tag[3]]
      if (under) found.push({ at: under, ring: s.lying, b: [inside(under[0] - w * part), under[1] + d, w, hh] })
    }
    if (tag && d < 64) for (const [x, to] of [[tag[0] + tag[2] + 3, tag[0] + tag[2] + 3 + d + 4], [tag[0] - 3, tag[0] - 7 - d - w]]) found.push({ at: [x, tag[1] + tag[3] / 2], b: [to, tag[1] + (tag[3] - hh) / 2, w, hh] })
  }
  return found.find(isFree)
}

/** Draws the notes. Returns those that lie on something, with the room they need. */
function notes(s, h) {
  const tight = []
  for (const n of s.el.querySelectorAll(':scope > tb-note')) {
    const key = list(n.getAttribute('at')).join(', '), point = s.at.get(key)
    if (!point) s.fail(`<tb-note at="${key}"> names nothing on it. Names here: ${[...s.at.keys()].slice(0, 6).join(' / ')}`)
    const words = n.textContent.replace(/\s+/g, ' ').trim(), most = Math.min(200, s.w * 0.44), rows = ['']
    for (const w of new Intl.Segmenter(s.lang, { granularity: 'word' }).segment(words)) {
      const next = rows.at(-1) + w.segment
      if (s.width(next, 13) > most && rows.at(-1) && !/^[\p{P}\s]/u.test(w.segment)) rows.push(w.segment.trimStart())
      else rows[rows.length - 1] = next
    }
    const w = Math.max(...rows.map((r) => s.width(r, 13))), hh = rows.length * 18, free = []
    for (const d of [26, 44, 64, 90, 120]) for (const [dx, dy] of [[0, -1], [0.7, -0.8], [-0.7, -0.8], [1, 0], [-1, 0], [0.7, 0.8], [-0.7, 0.8], [0, 1]]) {
      const cx = point[0] + dx * (d + (dx ? w / 2 : 0)), cy = point[1] + dy * (d + hh / 2), b = [Math.max(0, Math.min(s.w - w, cx - w / 2)), cy - hh / 2, w, hh]
      if (b[1] < 0 || b[1] + hh > h) continue
      free.push({ b, cost: d + s.busy.filter(([x, y, bw, bh]) => b[0] - 4 < x + bw && x < b[0] + w + 4 && b[1] - 2 < y + bh && y < b[1] + hh + 2).length * 60 })
    }
    const first = { at: point, ring: true, b: free.sort((p, q) => p.cost - q.cost)[0]?.b ?? [Math.min(s.w - w, point[0]), 0, w, hh] }
    const own = s.solid.find((o) => o.name === key), place = own ? freePlace(s, h, own, w, hh, first) : first
    if (!place) tight.push({ key, row: own.row, under: Boolean(own.under), high: hh + 14 })
    const { at, b, ring } = place ?? first, [sx, ey] = leaves(b, at), len = Math.hypot(sx - at[0], ey - at[1]) || 1, short = ring ? 7 : 0
    const anchor = b[0] + w / 2 < at[0] - 8 ? 'end' : b[0] + w / 2 > at[0] + 8 ? 'start' : 'middle', tx = anchor === 'end' ? b[0] + w : anchor === 'start' ? b[0] : b[0] + w / 2
    s.mark(`note: ${key}`, words, path(`M${r1(sx)} ${r1(ey)}L${r1(at[0] + ((sx - at[0]) / len) * short)} ${r1(at[1] + ((ey - at[1]) / len) * short)}`, '', 'pointer') + (ring ? `<circle cx="${r1(at[0])}" cy="${r1(at[1])}" r="5" class="ring"/>` : '') + rows.map((r, i) => s.text(tx, b[1] + 14 + i * 18, r, { size: 13, anchor, halo: true })).join(''))
    if (own) s.busy.push([Math.min(sx, at[0]) - 2, Math.min(ey, at[1]) - 2, Math.abs(sx - at[0]) + 4, Math.abs(ey - at[1]) + 4])
  }
  return tight
}

/** The words above. A name that is drawn in a colour wears it here too, so they read as the legend. */
function head(el, used) {
  const names = [...used.keys()].filter((n) => n.length > 1).sort((p, q) => q.length - p.length)
  const paint = (s) => names.length ? s.split(new RegExp(`(${names.map((n) => esc(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`)).map((p, i) => (i % 2 ? `<b style="--k:${used.get(names.find((n) => esc(n) === p))}">${p}</b>` : p)).join('') : s
  const [title, sub] = ['title', 'sub'].map((n) => paint(esc(el.getAttribute(n) ?? '').replace(/(\d) (?=\S)/g, '$1\u00a0')))
  el.querySelector(':scope > .tb-head').innerHTML = (title && `<strong>${title}</strong>`) + (sub && `<span>${sub}</span>`)
}

export const names = Object.keys(TYPES)

/** Draws one <tb-chart>. Throws a sentence for the agent when it cannot, and returns what it should know. */
export function drawChart(el) {
  const type = el.getAttribute('type')
  el.querySelector(':scope > .tb-plot')?.remove()
  if (!el.querySelector(':scope > .tb-head')) {
    const head = document.createElement('div')
    head.className = 'tb-head'
    el.prepend(head)
    if (el.getAttribute('source')) el.appendChild(document.createElement('small')).textContent = el.getAttribute('source')
  }
  const plot = document.createElement('div')
  plot.className = 'tb-plot'
  el.querySelector(':scope > .tb-head').after(plot)
  if (!Object.hasOwn(TYPES, type ?? '')) throw new Error(`type="${type ?? ''}" is not a chart. There are: ${names.join(' ')}`)
  const w = Math.floor(plot.clientWidth)
  head(el, new Map())
  if (w < 40) return
  el.room = plot.clientHeight
  const numbers = table(el)
  const draw = (tight) => {
    const s = new Sheet(el, w, numbers, tight), high = TYPES[type](s), h = limit(s, high) ?? high
    s.add(...s.top)
    return { s, h, tight: notes(s, h) }
  }
  let { s, h, tight } = draw([])
  if (tight.length) { // once more, with room for them
    const roomy = draw(tight)
    if (roomy.tight.length < tight.length) ({ s, h, tight } = roomy)
  }
  const told = s.told, lost = s.focus.filter((n) => !s.used.has(n)), look = el.getAttribute('look')
  if (lost.length) told.push(`focus="${lost.join()}" names nothing on it, or this type shows no focus`)
  if (look && !['night', 'paper'].includes(look)) told.push(`look="${look}" is not known. Use night or paper`)
  if (!s.focus.length && s.used.size > 8) told.push(`${s.used.size} colours are too many to tell apart. Name what matters in focus="…"`)
  for (const { key } of tight) told.push(`the words of <tb-note at="${key}"> lie on something else, as there is no free place for them. Shorten them, or give the chart more height`)
  if (s.focus.length || new Set(s.used.values()).size > 1) head(el, s.used)
  plot.innerHTML = `<svg width="${w}" height="${Math.ceil(h)}" role="group" aria-label="${esc(el.getAttribute('title') ?? type)}">${s.out.join('').replace(/style="(fill|stroke):(var\(--c\d\))/g, 'style="color:$2;$1:$2')}</svg>`
  return told
}
