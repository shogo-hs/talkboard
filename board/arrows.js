// What an arrow looks like: its shape says what became of what it carries. Pure geometry on the points route() gives, no DOM.
import { pathData } from './route.js'

/** What `does` can say, and how far each shape reaches to the sides, so that words keep clear of it. */
export const DOES = { lost: 12, stopped: 17, reply: 12, retry: 16, slow: 13, becomes: 24 }
/** flow="1" to "5": how thick the line is. */
export const FLOW = [2, 5, 9, 14, 20]

const len = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1])
const unit = (a, b) => ((l) => [(b[0] - a[0]) / l, (b[1] - a[1]) / l])(len(a, b) || 1)
const go = (p, u, d, side = 0) => [p[0] + u[0] * d - u[1] * side, p[1] + u[1] * d + u[0] * side]

/** The arrowhead at q, coming from p. */
const headAt = (p, q, long = 11, half = 6) => ((u) => `M${q}L${go(q, u, -long, half)}L${go(q, u, -long, -half)}Z`)(unit(p, q))
/** The line without its first and last few units. */
const trim = (pts, start, end) => pts.map((p, i) => (i === 0 ? go(p, unit(p, pts[1]), start) : i === pts.length - 1 ? go(p, unit(p, pts.at(-2)), end) : p))
/** The same line, moved aside. Its corners are right angles, so each moves along both of its sides. */
const beside = (pts, d) => pts.map((p, i) => [pts[i - 1] && unit(pts[i - 1], p), pts[i + 1] && unit(p, pts[i + 1])].filter(Boolean).reduce((q, u) => go(q, u, 0, d), p))

/** How far an arrow reaches to each side of its line. */
export const reachOf = ({ does, flow = 1 }) => Math.max(does ? DOES[does] : 0, flow > 2 ? FLOW[flow - 1] / 2 + 5 : 0)

/**
 * @param {number[][]} pts from route()
 * @returns {{ parts: { as: string, d: string, width?: number }[], half: number }}
 * parts in drawing order; half, the reach to each side
 */
export function arrow(pts, { does, flow = 1, both = false } = {}) {
  const width = FLOW[flow - 1], half = Math.max(6, width / 2 + 5), end = len(...pts.slice(-2)), long = Math.min(Math.max(11, half * 1.6), Math.max(11, end))
  const reach = reachOf({ does, flow })
  const wire = (line, as = 'wire', w = width) => ({ as, d: pathData(line, Math.max(8, w)), width: w })
  const head = (p, q, as = 'head') => ({ as, d: headAt(p, q, long, half) })
  const inset = flow > 1 ? long - 1 : 0 // a thick line would show beside the tip
  const start = both ? [head(pts[1], pts[0])] : []
  const whole = [wire(trim(pts, both ? inset : 0, inset)), head(pts.at(-2), pts.at(-1)), ...start]

  // What happens on the way happens on the longest stretch.
  const i = pts.reduce((best, p, k) => (k && len(pts[k - 1], p) > len(pts[best - 1], pts[best]) + 1 ? k : best), 1)
  const [a, b] = [pts[i - 1], pts[i]], room = len(a, b), u = unit(a, b), mid = go(a, u, room / 2)

  /** The arrow, open in the middle for a sign. */
  const broken = (gap) => [wire([...trim(pts, both ? inset : 0, 0).slice(0, i), go(mid, u, -gap)]), wire([go(mid, u, gap), ...trim(pts, 0, inset).slice(i)]), head(pts.at(-2), pts.at(-1)), ...start]

  if (does === 'lost') {
    const gap = 11 + width / 2, x = 7 + width / 4
    const cross = [[-x, -x, x, x], [x, -x, -x, x]].map(([p, q, r, s]) => `M${[mid[0] + p, mid[1] + q]}L${[mid[0] + r, mid[1] + s]}`).join('')
    return { parts: [wire([...pts.slice(0, i), go(mid, u, -gap)]), wire([go(mid, u, gap + 3), ...pts.slice(i)], 'wire rest', 3), { as: 'mark', d: cross, width: 5 }], half: reach }
  }
  if (does === 'stopped') {
    const [p, q] = pts.slice(-2), v = unit(p, q), last = len(p, q), wall = go(q, v, -Math.min(9, last * 0.3))
    const line = [...pts.slice(0, -1), go(wall, v, -4)]
    return { parts: [wire(trim(line, 0, inset)), head(p, line.at(-1)), { as: 'mark', d: `M${go(wall, v, 0, 16)}L${go(wall, v, 0, -16)}`, width: 6 }, ...start], half: reach }
  }
  if (does === 'reply') {
    const there = beside(pts, -6), back = beside(pts, 6).reverse()
    return { parts: [wire(there), head(there.at(-2), there.at(-1)), wire(back, 'wire back'), head(back.at(-2), back.at(-1), 'head back')], half: reach }
  }
  if (does === 'retry') {
    const r = 12, down = Math.abs(u[1]) > 0.5, at = (deg) => ((t) => [mid[0] + r * Math.cos(t), mid[1] + r * Math.sin(t)])(((deg + (down ? 90 : 0)) * Math.PI) / 180)
    // Round and round: most of a circle, its tip pointing on along it.
    return { parts: [...broken(r + 6), { as: 'wire', d: `M${at(-20)}A${r} ${r} 0 1 1 ${at(-85)}`, width: 3 }, { as: 'head', d: headAt(at(-85), go(at(-85), down ? [0, 1] : [1, 0], 9, 1), 11, 7) }], half: reach }
  }
  if (does === 'slow') {
    const stop = i === pts.length - 1 ? long + 4 : 0, c = go(a, u, (room - stop) / 2)
    const r = 11, d = `M${go(c, [1, 0], -r)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0M${go(c, [0, 1], -6)}L${c}L${go(c, [1, 0], 5, 2)}`
    const wave = (p, q) => {
      const l = len(p, q), n = Math.max(2, 2 * Math.round(l / 22))
      return `L${p}` + Array.from({ length: n }, (_, k) => `Q${go(p, u, ((k + 0.5) * l) / n, (k % 2 ? 1 : -1) * Math.min(10, l / 2))} ${go(p, u, ((k + 1) * l) / n)}`).join('')
    }
    const first = pathData([...pts.slice(0, i), go(a, u, 1)]) + wave(go(a, u, 1), go(c, u, -r - 4))
    const rest = `M${go(c, u, r + 4)}` + wave(go(c, u, r + 4), go(b, u, -stop)) + trim(pts, 0, inset).slice(i).map((p) => `L${p}`).join('')
    return { parts: [{ as: 'wire', d: first, width }, { as: 'wire', d: rest, width }, { as: 'mark clock', d, width: 2.5 }, head(pts.at(-2), pts.at(-1)), ...start], half: reach }
  }
  if (does === 'becomes') {
    // One outline, body and head. Slimmer where it has to turn close to the box.
    const k = Math.max(0.45, Math.min(1, end / 38)), line = trim(pts, 5 * k, 5 * k), tip = line.at(-1), v = unit(line.at(-2), tip)
    const L = Math.min(28 * k, len(line.at(-2), tip) - (pts.length > 2 ? 12 * k : 8)), body = trim(line, 0, L)
    const round = [...beside(body, 12 * k), go(tip, v, -L, 22 * k), tip, go(tip, v, -L, -22 * k), ...beside(body, -12 * k).reverse()]
    return { parts: [{ as: 'face', d: `M${round.join('L')}Z` }], half: reach }
  }
  return { parts: whole, half: reach }
}
