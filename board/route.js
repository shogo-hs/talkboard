// Orthogonal arrow routing between measured rectangles. Pure functions, no DOM.
// ponytail: tries a fixed set of elbow shapes and keeps the cheapest; swap in a grid search if dense boards need detours.
const STUB = 14 // how far an arrow runs straight before it bends
const LANES = [0, 12, 24] // parallel detours sit side by side instead of on top of each other
const NORMAL = { l: [-1, 0], r: [1, 0], t: [0, -1], b: [0, 1] }

const port = (r, side, f) =>
  side === 'l' ? [r.x, r.y + r.h * f]
  : side === 'r' ? [r.x + r.w, r.y + r.h * f]
  : side === 't' ? [r.x + r.w * f, r.y]
  : [r.x + r.w * f, r.y + r.h]

function shapes(a, sa, b, sb, stub) {
  const [nax, nay] = NORMAL[sa], [nbx, nby] = NORMAL[sb]
  const p = [a[0] + nax * stub, a[1] + nay * stub], q = [b[0] + nbx * stub, b[1] + nby * stub]
  const out = []
  if (nax && nbx) {
    const xs = nax === nbx ? LANES.map((d) => (nax > 0 ? Math.max(p[0], q[0]) + d : Math.min(p[0], q[0]) - d)) : [(a[0] + b[0]) / 2, p[0], q[0]]
    for (const x of xs) out.push([a, [x, a[1]], [x, b[1]], b])
    if (nax !== nbx) for (const y of [(a[1] + b[1]) / 2]) out.push([a, p, [p[0], y], [q[0], y], q, b])
  } else if (nay && nby) {
    const ys = nay === nby ? LANES.map((d) => (nay > 0 ? Math.max(p[1], q[1]) + d : Math.min(p[1], q[1]) - d)) : [(a[1] + b[1]) / 2, p[1], q[1]]
    for (const y of ys) out.push([a, [a[0], y], [b[0], y], b])
    if (nay !== nby) for (const x of [(a[0] + b[0]) / 2]) out.push([a, p, [x, p[1]], [x, q[1]], q, b])
  } else if (nax) out.push([a, [b[0], a[1]], b])
  else out.push([a, [a[0], b[1]], b])
  return out
}

/** Drops repeated and collinear points. */
function tidy(pts) {
  const out = []
  for (const p of pts) {
    const q = out.at(-1), o = out.at(-2)
    if (q && Math.abs(p[0] - q[0]) < 0.5 && Math.abs(p[1] - q[1]) < 0.5) continue
    if (o && ((Math.abs(o[0] - q[0]) < 0.5 && Math.abs(q[0] - p[0]) < 0.5) || (Math.abs(o[1] - q[1]) < 0.5 && Math.abs(q[1] - p[1]) < 0.5))) out.pop()
    out.push(p)
  }
  return out
}

const segments = (pts) => pts.slice(1).map((p, i) => [pts[i], p])
const span = (s) => ({ x: Math.min(s[0][0], s[1][0]), y: Math.min(s[0][1], s[1][1]), X: Math.max(s[0][0], s[1][0]), Y: Math.max(s[0][1], s[1][1]) })
export const cutsBox = (s, r, pad = 0) => {
  const m = span(s)
  return m.X > r.x - pad && m.x < r.x + r.w + pad && m.Y > r.y - pad && m.y < r.y + r.h + pad
}

function badDirection(pts, sa, sb) {
  const [nax, nay] = NORMAL[sa], [nbx, nby] = NORMAL[sb]
  const [a, a2] = pts, b = pts.at(-1), b2 = pts.at(-2)
  return (a2[0] - a[0]) * nax + (a2[1] - a[1]) * nay < 8 || (b2[0] - b[0]) * nbx + (b2[1] - b[1]) * nby < 8
}

/**
 * @param {{x:number,y:number,w:number,h:number}} A from  @param {typeof A} B to
 * @param {(typeof A)[]} walls rectangles to stay clear of
 * @param {number[][][]} drawn wires already placed
 * @param {number} width of the board; wires stay inside it
 * @param {number} half how far the arrow reaches to each side of its line
 */
export function route(A, B, walls, drawn, width = Infinity, half = 0) {
  let best = null, cost = Infinity
  const taken = drawn.flatMap(segments)
  const ports = (o, vertical) => {
    // Ports in the shared stretch give a straight line even when the boxes differ in size.
    const [r, s] = o
    const lo = vertical ? Math.max(r.x, s.x) : Math.max(r.y, s.y)
    const hi = vertical ? Math.min(r.x + r.w, s.x + s.w) : Math.min(r.y + r.h, s.y + s.h)
    const base = vertical ? r.x : r.y, size = (vertical ? r.w : r.h) || 1
    const shared = hi - lo > 16 ? [0.5, 0.25, 0.75].map((f) => (lo + (hi - lo) * f - base) / size) : []
    return [...shared, 0.5, 0.28, 0.72]
  }
  for (const sa of 'rlbt') for (const sb of 'lrtb') {
    for (const fa of ports([A, B], 'tb'.includes(sa))) for (const fb of ports([B, A], 'tb'.includes(sb))) {
      const a = port(A, sa, fa), b = port(B, sb, fb)
      for (const raw of shapes(a, sa, b, sb, STUB + half)) {
        const pts = tidy(raw)
        if (pts.length < 2 || badDirection(pts, sa, sb)) continue
        const segs = segments(pts)
        let c = (pts.length - 2) * 45 + Math.abs(fa - 0.5) * 12 + Math.abs(fb - 0.5) * 12
        for (const s of segs) {
          c += Math.abs(s[0][0] - s[1][0]) + Math.abs(s[0][1] - s[1][1])
          if (c >= cost) break
          if (Math.min(s[0][0], s[1][0]) < 3 + half || Math.max(s[0][0], s[1][0]) > width - 3 - half) c += 2500
          for (const w of walls) if (cutsBox(s, w, 5 + half)) c += 900
          if (cutsBox(s, A, -2) || cutsBox(s, B, -2)) c += 900
          const m = span(s), flat = m.Y - m.y < 1
          for (const t of taken) {
            const n = span(t), tflat = n.Y - n.y < 1
            const pad = flat === tflat ? 9 + half : 0
            if (m.X >= n.x - pad && m.x <= n.X + pad && m.Y >= n.y - pad && m.y <= n.Y + pad) c += flat === tflat ? 260 : 70
          }
        }
        if (c < cost) { cost = c; best = pts }
      }
    }
  }
  // No room for a wide arrow: it goes where a thin one would.
  return half && cost >= 900 ? route(A, B, walls, drawn, width) : best
}

/** SVG path data with rounded corners. */
export function pathData(pts, radius = 8) {
  let d = `M${pts[0]}`
  for (let i = 1; i < pts.length - 1; i++) {
    const [p, q, r] = [pts[i - 1], pts[i], pts[i + 1]]
    const cut = (u, v) => {
      const len = Math.hypot(v[0] - u[0], v[1] - u[1]) || 1, k = Math.min(radius, len / 2) / len
      return [u[0] + (v[0] - u[0]) * k, u[1] + (v[1] - u[1]) * k]
    }
    d += `L${cut(q, p)}Q${q} ${cut(q, r)}`
  }
  return d + `L${pts.at(-1)}`
}

/** Best centre for a label of size w×h: on a long stretch of the wire, else just beside it; off boxes, labels, and the arrowhead. A line that reaches `half` to each side is never written over. */
export function placeLabel(pts, w, h, boxes, labels, width = Infinity, half = 0) {
  let best = null, cost = Infinity
  const tip = pts.at(-1), head = { x: tip[0] - 14, y: tip[1] - 14, w: 28, h: 28 }
  for (const [a, b] of segments(pts)) {
    const flat = Math.abs(a[1] - b[1]) < 1, len = Math.hypot(b[0] - a[0], b[1] - a[1])
    const room = len > (flat ? w : h) + 36
    const beside = flat ? [[0, -h / 2 - 4 - half], [0, h / 2 + 4 + half]] : [[w / 2 + 6 + half, 0], [-w / 2 - 6 - half, 0]]
    for (const t of [0.5, 0.35, 0.65, 0.2, 0.8]) for (const [i, [dx, dy]] of [[0, 0], ...beside].entries()) {
      const cx = a[0] + (b[0] - a[0]) * t + dx, cy = a[1] + (b[1] - a[1]) * t + dy
      const r = { x: cx - w / 2, y: cy - h / 2 }
      const lap = (o) => Math.max(0, Math.min(r.x + w, o.x + o.w) - Math.max(r.x, o.x)) * Math.max(0, Math.min(r.y + h, o.y + o.h) - Math.max(r.y, o.y))
      let c = [...boxes, ...labels, head].reduce((n, o) => n + lap(o), 0) * 10 + Math.abs(t - 0.5) * 40 - Math.min(len, 200) / 10
      if (half ? !i : i ? room : !room) c += half ? 1500 : 60
      if (i === 2) c += 5
      // A label beside the wire has no background, so no other part of its own wire may run through it.
      if (i && segments(pts).some((s) => cutsBox(s, { ...r, w, h }, 1 + half))) c += 1500
      if (r.x < 2 || r.x + w > width - 2) c += 1e5
      if (c < cost) { cost = c; best = { x: cx, y: cy, beside: i > 0 } }
    }
  }
  return best
}
