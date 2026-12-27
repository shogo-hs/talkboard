// pic="robot worry map": people, robots and things put together from words. Pure functions, no DOM; the CLI reads the names from here too.
// Every drawing is made for this file on a field of 120 × 120 units. Outlines use --o, which turns light in the dark.

const N = '#22303c', W = '#ffffff', S = '#dfe5ea', M = '#8b98a5', D = '#d8483a', G = '#2f9e5b', Y = '#f5c542', B = '#4a90d0', O = '#ef9a3d', V = '#9a78cf', T = '#a8743f', Q = '#cfe6f7', E = '#f6ead2', K = 'var(--o)'
const SKIN = '#f2c4a0', DARK = '#8d5a3b', TAN = '#d9a074', LIT = '#6fdc95', TEAL = '#35a79c', TEXT = '#9aa7b3', CARTON = '#d9a566', STEEL = '#5b6b7a'
const TONES = { blue: B, green: G, amber: Y, red: D, purple: V, gray: M, orange: O, pink: '#e88fb0', teal: TEAL, brown: T, white: '#d3dbe2', black: '#3a4653' }

const p = (d, fill = 'none', more = '') => `<path d="${d}" fill="${fill}"${more}/>`
const l = (d, color = K, width = 5, more = '') => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}"${more}/>`
const r = (x, y, w, h, rx, fill = 'none', more = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}"${more}/>`
const c = (x, y, rad, fill = 'none', more = '') => `<circle cx="${x}" cy="${y}" r="${rad}" fill="${fill}"${more}/>`
const e = (x, y, rx, ry, fill = 'none') => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}"/>`
const flat = (s) => `<g stroke="none">${s}</g>`
const at = (x, y, k, s) => `<g transform="translate(${x} ${y}) scale(${k})">${s}</g>`
const turn = (a, s, x = 60, y = 60) => `<g transform="rotate(${a} ${x} ${y})">${s}</g>`
const flip = (s) => `<g transform="translate(120 0) scale(-1 1)">${s}</g>`
const each = (list, f) => list.map(f).join('')
/** The part that takes a colour word. */
const m = (color) => `var(--c, ${color})`
const tint = (color, s) => `<g style="--c:${color}">${s}</g>`

const tick = (x, y, k = 1, color = W) => l(`M${x - 8 * k} ${y}L${x - 2 * k} ${y + 6 * k}L${x + 8 * k} ${y - 6 * k}`, color, 5 * k)
const cross = (x, y, k = 1, color = W) => l(`M${x - 6 * k} ${y - 6 * k}L${x + 6 * k} ${y + 6 * k}M${x + 6 * k} ${y - 6 * k}L${x - 6 * k} ${y + 6 * k}`, color, 5 * k)
const lines = (x, ys, w) => l(ys.map((y, i) => `M${x} ${y}H${x + w * (i === ys.length - 1 ? 0.6 : 1)}`).join(''), TEXT)
const sheet = (inside) => p('M26 10H70L94 34V110H26Z', W) + p('M70 10V34H94', S) + inside
const spark = (x, y, k, color) => p(`M${x} ${y - k}Q${x + k * 0.15} ${y - k * 0.15} ${x + k} ${y}Q${x + k * 0.15} ${y + k * 0.15} ${x} ${y + k}Q${x - k * 0.15} ${y + k * 0.15} ${x - k} ${y}Q${x - k * 0.15} ${y - k * 0.15} ${x} ${y - k}Z`, color)
const heart = (color) => p('M60 100Q16 68 18 42A21 21 0 0 1 60 36A21 21 0 0 1 102 42Q104 68 60 100Z', color)
const drop = (color) => p('M60 12Q92 54 92 74A32 32 0 0 1 28 74Q28 54 60 12Z', color)
const wheel = (x, y = 92, rad = 11) => c(x, y, rad, N) + flat(c(x, y, rad * 0.4, S))
const page = (inside) => r(8, 16, 104, 88, 9, W) + p('M8 38V25Q8 16 17 16H103Q112 16 112 25V38Z', m(B)) + flat(c(21, 27, 4, W) + c(33, 27, 4, W) + c(45, 27, 4, W)) + inside
const bubble = (color, inside) => p('M18 14H102Q112 14 112 24V70Q112 80 102 80H58L34 106V80H18Q8 80 8 70V24Q8 14 18 14Z', m(color)) + inside
const padlock = (shackle) => l(shackle, K, 11) + r(20, 52, 80, 58, 10, m(Y)) + flat(c(60, 74, 8, N) + r(56, 76, 8, 20, 3, N))
const doorway = (inside) => r(26, 8, 68, 102, 3, N) + inside
const flame = () => p('M60 8Q92 40 94 72A34 38 0 0 1 26 74Q26 54 42 42Q44 58 52 58Q48 30 60 8Z', m(O)) + flat(p('M60 60Q78 78 76 92A16 17 0 0 1 44 92Q44 76 60 60Z', Y))
const bug = () => l('M34 44L16 32M30 66H8M34 86L16 100M86 44L104 32M90 66H112M86 86L104 100M48 22L38 8M72 22L82 8', K, 6) + e(60, 70, 32, 38, m(D)) + p('M38 42A23 22 0 0 1 82 42Z', N) + l('M60 44V106', N, 4) + flat(c(45, 66, 6, N) + c(75, 66, 6, N) + c(46, 88, 5, N) + c(74, 88, 5, N) + c(51, 32, 4, W) + c(69, 32, 4, W))

const LEVEL = { empty: 0, low: 0.18, half: 0.5, full: 0.96, over: 1.06 }
const levelOf = (o, usual = 0.5) => LEVEL[o.level] ?? usual
const upTo = (o) => Math.min(1, levelOf(o))
const hot = (o, color) => m(o.level === 'over' ? D : o.level === 'low' ? O : color)
const wet = (o, color) => m(o.level === 'low' ? O : color)
/** Water over the rim: a crest that hangs over both sides, drops below it, a puddle. Lighter than what is inside, or it looks like a cloth over the vessel. */
const POUR = '#c4e7fb'
const splash = (x, y) => p(`M${x} ${y - 10}Q${x + 8} ${y} ${x} ${y + 6}Q${x - 8} ${y} ${x} ${y - 10}Z`, POUR, ' stroke-width="3"')
const spill = (o) => (o.level === 'over' ? e(60, 110, 56, 7, POUR) + p('M8 46Q4 22 26 22Q42 8 60 18Q78 8 94 22Q116 22 112 46Q109 60 103 48Q99 35 88 35Q74 30 60 36Q46 30 32 35Q21 35 17 48Q11 60 8 46Z', POUR) + splash(12, 80) + splash(108, 76) + splash(20, 11) + splash(100, 11) : '')
function tank(o) {
  // More than it holds: blocks piled over the rim, and the ones that fell.
  const block = (x, y, a, color) => turn(a, r(x - 9, y - 9, 18, 18, 3, color, ' stroke-width="4"'), x, y)
  const blocks = o.level === 'over' ? block(42, 24, -8, Y) + block(63, 27, 6, O) + block(82, 23, 14, Y) + block(53, 12, 10, O) + block(74, 12, -10, Y) + block(108, 50, 28, O) + block(13, 106, -14, Y) + block(107, 106, 10, O) : ''
  const y = 98 - 72 * upTo(o), color = wet(o, B)
  return p('M16 26V98A44 14 0 0 0 104 98V26Z', S) + (upTo(o) ? flat(p(`M16 ${y}V98A44 14 0 0 0 104 98V${y}Z`, color) + e(60, y, 44, 14, color) + e(60, y, 44, 14, '#ffffff55')) : '') + p('M16 26V98A44 14 0 0 0 104 98V26') + e(60, 26, 44, 14) + blocks
}
function hourglass(o) {
  const f = upTo(o), y = 24 + 24 * (1 - f), left = 36 + 14 * (1 - f)
  const above = f > 0.1 ? p(`M${left} ${y}H${120 - left}Q78 46 60 56Q42 46 ${left} ${y}Z`, m(O)) : '', below = f < 0.9 ? p(`M34 103Q38 ${66 + 30 * f} 60 ${66 + 30 * f}Q82 ${66 + 30 * f} 86 103Z`, m(O)) : ''
  return p('M28 14H92Q92 44 68 60Q92 76 92 106H28Q28 76 52 60Q28 44 28 14Z', Q) + flat(above + below) + l('M20 12H100M20 108H100', K, 9)
}
const escape = (s) => s.replace(/[&<>"]/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[x])
/** The board of a sign is as wide as its words at a size that can be read on a phone. */
function board(s) {
  const ems = [...s].reduce((n, x) => n + (x.codePointAt(0) > 0x2e80 ? 1 : 0.68), 0), size = Math.min(44, Math.max(36, 94 / ems))
  return { size, width: Math.max(112, Math.round(ems * size) + 18) }
}
function text(s) {
  const { size, width } = board(s)
  return `<text x="${4 + width / 2}" y="${(45 + size * 0.36).toFixed(1)}" font-size="${size.toFixed(1)}" font-weight="700" text-anchor="middle" stroke="none" fill="${m(N)}">${escape(s)}</text>`
}

// ---------------------------------------------------------------- things: name → drawing. Those that can be filled read o.level.

const THINGS = {
  paper: {
    doc: () => sheet(lines(38, [50, 66, 82], 44)),
    code: () => sheet(l('M48 54L36 68L48 82M72 54L84 68L72 82', m(B), 6) + l('M64 50L56 86', TEXT)),
    checklist: () => r(22, 16, 76, 94, 8, W) + r(42, 8, 36, 16, 5, m(T)) + each([42, 64, 86], (y) => tick(40, y, 0.9, G)) + l('M58 42H84M58 64H84M58 86H76', TEXT),
    map: () => p('M10 26L42 16L78 28L110 18V94L78 104L42 92L10 102Z', E) + l('M42 16V92M78 28V104', '#d8c8a4', 3) + l('M22 84Q34 58 54 68T72 62', N, 4, ' stroke-dasharray="7 8"') + p('M86 70Q70 52 70 42A16 16 0 0 1 102 42Q102 52 86 70Z', m(D)) + flat(c(86, 42, 6, W)),
    blueprint: () => r(8, 18, 104, 84, 5, m('#3f6fb5')) + l('M24 82V50L48 34L72 50V82ZM42 82V64H54V82M84 40H100M84 54H100M84 68H94', W, 4),
    book: () => p('M22 100V22Q22 10 34 10H98V90H34Q22 90 22 100', m(B)) + p('M98 90V110H34Q22 110 22 100Q22 90 34 90Z', W) + l('M42 32H78M42 46H66', W),
    manual: () => p('M60 28Q40 14 10 20V94Q40 88 60 102Q80 88 110 94V20Q80 14 60 28Z', W) + l('M60 28V102') + lines(22, [40, 54, 68], 26) + lines(74, [40, 54, 68], 24),
    notebook: () => r(26, 10, 72, 100, 8, m(O)) + flat(r(46, 28, 40, 26, 3, W)) + l('M18 30H34M18 50H34M18 70H34M18 90H34'),
    letter: () => r(10, 26, 100, 70, 8, m(W)) + p('M12 30L60 68L108 30'),
    folder: () => p('M10 28Q10 22 16 22H44L54 34H104Q110 34 110 40V96H10Z', m(Y)) + l('M10 50H110'),
    receipt: () => p('M28 8H92V108L81 100L70 108L60 100L50 108L39 100L28 108Z', W) + lines(40, [28, 42, 56], 40) + l('M40 76H80', m(N), 7),
    ticket: () => p('M8 36H112V50A11 11 0 0 0 112 72V86H8V72A11 11 0 0 0 8 50Z', m(Y)) + l('M80 40V82', W, 4, ' stroke-dasharray="6 8"') + l('M24 54H64M24 68H52', N),
    card: () => r(8, 26, 104, 68, 10, m(B)) + flat(r(8, 40, 104, 15, 0, N) + r(20, 68, 22, 14, 3, Y)) + l('M70 78H98', W),
    badge: () => r(10, 24, 100, 74, 9, W) + flat(c(38, 52, 11, m(B)) + p('M20 84Q20 66 38 66Q56 66 56 84Z', m(B))) + lines(68, [48, 62, 76], 30) + r(46, 14, 28, 14, 4, M),
    table: () => r(10, 18, 100, 84, 6, W) + flat(p('M12 24Q12 20 16 20H104Q108 20 108 24V40H12Z', m(G))) + l('M10 40H110M10 61H110M10 82H110M44 40V102M78 40V102', K, 3.5),
    bars: () => l('M14 12V106H110') + r(28, 66, 18, 38, 2, M) + r(56, 44, 18, 60, 2, M) + r(84, 22, 18, 82, 2, m(B)),
    rising: () => l('M14 12V106H110') + l('M24 88L48 64L66 74L98 30M78 28H100V50', m(G), 8),
    falling: () => l('M14 12V106H110') + l('M24 28L48 52L66 42L98 86M100 66V88H78', m(D), 8),
    pie: () => c(60, 60, 48, S) + p('M60 60V12A48 48 0 0 1 100 86Z', m(B)),
    calendar: () => r(12, 20, 96, 88, 9, W) + p('M12 46V29Q12 20 21 20H99Q108 20 108 29V46Z', m(D)) + l('M36 10V28M84 10V28') + flat(each([30, 52, 74], (x) => r(x, 58, 14, 14, 3, S)) + r(30, 82, 14, 14, 3, S) + r(52, 82, 14, 14, 3, S) + r(73, 81, 17, 17, 3, m(D))),
    photo: () => r(10, 18, 100, 84, 6, W) + flat(r(19, 27, 82, 66, 2, Q) + c(80, 44, 9, Y) + p('M19 93L46 54L66 80L78 68L101 93Z', m(G))),
    note: () => p('M16 14H104V78L76 106H16Z', m(Y)) + p('M104 78H76V106Z', '#fff3c4') + l('M32 38H88M32 56H74', N),
    contract: () => sheet(lines(38, [46, 60], 44) + l('M36 90Q44 72 48 86T62 84', B, 4) + c(80, 90, 12, m(D))),
    news: () => r(12, 14, 96, 92, 4, W) + flat(r(22, 24, 76, 16, 2, N) + r(22, 50, 34, 30, 2, m(B))) + lines(66, [54, 68, 82], 32) + l('M22 92H56', TEXT),
    speech: () => bubble(W, flat(c(36, 47, 6, N) + c(60, 47, 6, N) + c(84, 47, 6, N))),
    prompt: () => bubble(N, l('M30 34L46 48L30 62M56 62H82', LIT, 7)),
    thought: () => p('M34 82A22 22 0 0 1 22 42A24 24 0 0 1 58 20A24 24 0 0 1 98 36A22 22 0 0 1 92 80Q82 90 68 82Q52 92 34 82Z', m(W)) + c(34, 98, 7, m(W)) + c(18, 110, 4, m(W)),
    sign: (o) => l('M60 76V116', K, 8) + r(4, 12, o.sign ? board(o.sign).width : 112, 66, 8, W) + (o.sign ? text(o.sign) : lines(24, [36, 54], 72)),
  },
  computers: {
    server: () => each([14, 48, 82], (y) => r(16, y, 88, 28, 6, m(STEEL)) + flat(c(32, y + 14, 5, LIT)) + l(`M54 ${y + 14}H88`, S)),
    database: tank,
    computer: () => p('M48 84H72L76 104H44Z', S) + r(10, 14, 100, 70, 8, m(STEEL)) + flat(r(18, 22, 84, 54, 3, N)) + l('M32 38L44 49L32 60M54 60H72', LIT) + l('M34 106H86'),
    laptop: () => r(20, 20, 80, 66, 7, m(STEEL)) + flat(r(28, 28, 64, 50, 2, Q)) + l('M40 46H72M40 60H62', B) + p('M4 88H116L108 102H12Z', S),
    phone: () => r(32, 6, 56, 108, 12, N) + flat(r(38, 20, 44, 76, 2, Q) + r(46, 72, 28, 14, 6, m(G)) + c(60, 105, 3.5, W)) + lines(46, [36, 50], 28),
    window: () => page(flat(r(20, 50, 32, 42, 4, S)) + lines(64, [56, 70, 84], 34)),
    form: () => page(r(22, 48, 76, 14, 4, W) + r(22, 74, 38, 14, 4, W) + r(74, 72, 26, 20, 6, m(B))),
    terminal: () => r(8, 16, 104, 88, 9, N) + l('M26 44L42 58L26 72M52 74H78', m(LIT), 7),
    cart: () => p('M30 34H106L94 74H40Z', m(B)) + l('M6 20H24L40 80H96') + wheel(48, 98, 8) + wheel(88, 98, 8),
    cloud: () => p('M32 92A24 24 0 0 1 28 46A32 32 0 0 1 88 38A27 27 0 0 1 90 92Z', m(W)),
    chip: () => l('M40 8V112M60 8V112M80 8V112M8 40H112M8 60H112M8 80H112', M) + r(24, 24, 72, 72, 8, m('#3a4653')) + r(42, 42, 36, 36, 4, S),
    memory: () => l('M14 84V94M28 84V94M42 84V94M56 84V94M70 84V94M84 84V94M98 84V94M108 84V94', Y) + p('M6 38H114V82H6Z', m(G)) + flat(each([16, 42, 68, 94], (x) => r(x - 1, 48, 16, 22, 2, N))),
    disk: () => r(20, 10, 80, 100, 9, m(M)) + c(60, 50, 30, S) + c(60, 50, 8, W) + l('M88 94L68 60', N, 6),
    network: () => l('M60 28V98M60 60L26 92M60 60L94 92') + c(60, 24, 14, m(B)) + c(24, 96, 13, W) + c(60, 98, 13, W) + c(96, 96, 13, W),
    router: () => l('M34 66V30M86 66V30') + l('M46 30A20 20 0 0 1 74 30M36 16A34 34 0 0 1 84 16', m(B)) + r(12, 64, 96, 34, 9, W) + flat(c(32, 81, 5, G) + c(50, 81, 5, G) + c(68, 81, 5, Y)),
    plug: () => l('M60 78V112', K, 7) + l('M46 40V14M74 40V14', K, 8) + p('M34 42H86V58A26 24 0 0 1 34 58Z', m(O)),
    socket: () => r(16, 16, 88, 88, 16, W) + c(60, 60, 30, S) + flat(r(45, 48, 8, 24, 3, N) + r(67, 48, 8, 24, 3, N)),
    container: () => p('M4 46L28 26H116V78L92 98H4Z', m(B)) + l('M4 46H92V98M92 46L116 26') + l('M18 58V86M33 58V86M48 58V86M63 58V86M78 58V86', W, 4) + l('M104 48V74', W, 4),
    package: () => p('M12 38L60 18L108 38V90L60 110L12 90Z', m(CARTON)) + l('M12 38L60 58L108 38M60 58V110') + l('M36 28L84 48V64', E, 6),
    queue: () => each([5, 43, 81], (x, i) => r(x, 34, 34, 34, 4, i === 2 ? m(B) : E)) + r(3, 70, 114, 30, 15, STEEL) + each([20, 47, 73, 100], (x) => c(x, 85, 6, S)),
    log: () => p('M26 14H96V92H40V104A12 12 0 0 1 16 104V92H26Z', E) + p('M40 92H106V104Q106 116 94 116H28Q40 114 40 104Z', E) + lines(42, [34, 50, 66], 40),
    branch: () => l('M32 34V86M88 46Q88 66 60 68Q32 70 32 86', K, 7) + c(32, 24, 13, W) + c(32, 98, 13, W) + c(88, 34, 13, m(G)),
    merge: () => l('M28 30Q28 66 60 72Q92 66 92 30M60 72V92', K, 7) + c(28, 24, 13, m(V)) + c(92, 24, 13, m(B)) + c(60, 98, 13, m(G)),
    link: () => turn(-40, l('M52 44H28A16 16 0 0 0 28 76H52M68 44H92A16 16 0 0 1 92 76H68M42 60H78', K, 19) + l('M52 44H28A16 16 0 0 0 28 76H52M68 44H92A16 16 0 0 1 92 76H68', m(B), 9) + l('M42 60H78', W, 9)),
    hook: () => { const d = 'M64 22V80A22 22 0 1 1 20 80V68'; return l(d, K, 19) + l(d, m(M), 9) + c(64, 18, 11, W) + p('M20 46L34 72H6Z', m(M)) },
    camera: () => p('M40 32L48 16H72L80 32Z', m('#3a4653')) + r(8, 32, 104, 70, 10, m('#3a4653')) + c(60, 66, 25, S) + c(60, 66, 14, B),
    mic: () => l('M30 54Q30 86 60 86Q90 86 90 54M60 86V108M40 110H80', K, 6) + r(42, 8, 36, 64, 18, m(D)) + l('M46 34H62M46 48H62', W, 4),
    speaker: () => p('M12 44H34L62 20V100L34 76H12Z', m(STEEL)) + l('M76 44Q86 60 76 76M90 32Q108 60 90 88', K, 7),
    headphones: () => l('M20 74V62A40 40 0 0 1 100 62V74', K, 9) + r(8, 64, 26, 42, 10, m(B)) + r(86, 64, 26, 42, 10, m(B)),
    ear: () => p('M34 48A27 27 0 0 1 88 48Q88 66 76 76Q70 82 68 94A15 15 0 0 1 38 96Z', m(SKIN)) + l('M46 50A15 15 0 0 1 76 50Q74 62 62 64Q54 70 60 80', '#b9805c'),
    eye: () => p('M6 60Q60 4 114 60Q60 116 6 60Z', W) + c(60, 60, 22, m(B)) + flat(c(60, 60, 10, N) + c(67, 53, 5, W)),
    keyboard: () => r(4, 34, 112, 58, 9, m(S)) + flat(each([14, 33, 52, 71, 90], (x) => r(x, 44, 14, 11, 2, N)) + each([22, 41, 60, 79], (x) => r(x, 60, 14, 11, 2, N)) + r(32, 77, 56, 8, 3, N)),
    printer: () => r(30, 8, 60, 36, 3, W) + r(10, 38, 100, 46, 9, m(STEEL)) + p('M30 68H90V110H30Z', W) + lines(42, [82, 96], 36) + flat(c(96, 52, 4, LIT)),
    battery: (o) => flat(r(98, 47, 14, 26, 4, K)) + r(6, 34, 94, 52, 9, W) + (upTo(o) ? flat(r(14, 42, 78 * upTo(o), 36, 3, hot(o, G))) : ''),
    antenna: () => l('M46 88L34 112H72L58 92') + p('M16 42Q10 88 62 96Z', S) + l('M38 70L66 42', K, 6) + c(70, 38, 7, m(D)) + l('M82 26A20 20 0 0 1 88 50M94 12A38 38 0 0 1 104 60', m(D)),
    sensor: () => r(8, 22, 56, 76, 12, W) + c(36, 50, 16, m(B)) + flat(c(31, 45, 5, W) + c(36, 82, 5, D)) + l('M78 44Q86 60 78 76M92 32Q108 60 92 88', m(O), 8),
    brain: () => p('M58 20Q46 6 32 16Q16 18 18 36Q4 46 12 62Q6 80 24 88Q30 106 48 102Q58 100 58 90ZM62 20Q74 6 88 16Q104 18 102 36Q116 46 108 62Q114 80 96 88Q90 106 72 102Q62 100 62 90Z', m('#f0a3b4')) + l('M44 34Q30 36 32 50M44 62Q26 60 28 76M76 34Q90 36 88 50M76 62Q94 60 92 76', '#b95d74', 4),
    neurons: () => l(each([34, 86], (y) => each([18, 60, 102], (z) => `M20 ${y}L60 ${z}`)) + each([18, 60, 102], (z) => `M60 ${z}L102 60`), K, 4) + c(20, 34, 11, W) + c(20, 86, 11, W) + c(60, 18, 11, m(V)) + c(60, 60, 11, m(V)) + c(60, 102, 11, m(V)) + c(102, 60, 11, G),
  },
  safety: {
    key: () => l('M56 60H110M106 60V80M88 60V76', K, 17) + c(34, 60, 27, m(Y)) + c(28, 60, 8, W) + l('M58 60H110M106 60V79M88 60V75', m(Y), 8),
    lock: () => padlock('M36 54V38A24 24 0 0 1 84 38V54'),
    unlock: () => padlock('M36 54V32A23 23 0 0 1 80 22'),
    shield: () => p('M60 8L104 24V58Q104 92 60 112Q16 92 16 58V24Z', m(B)) + flat(p('M60 20V98Q28 82 28 56V32Z', '#ffffff55')),
    wall: () => r(6, 20, 108, 84, 3, m('#c8694a')) + l('M10 48H110M10 76H110M42 24V48M80 24V48M24 48V76M60 48V76M96 48V76M42 76V100M80 76V100', E, 4),
    gate: () => l('M20 110V22M100 110V22', K, 10) + r(16, 38, 88, 20, 3, W) + flat(p('M28 40H44L36 56H20ZM60 40H76L68 56H52ZM92 40H102V50L98 56H84Z', m(D))) + l('M4 110H40M80 110H116'),
    fence: () => l('M4 52H116M4 84H116', K, 6) + each([10, 34, 58, 82], (x) => p(`M${x} 110V34L${x + 9} 20L${x + 18} 34V110Z`, m(E))),
    disguise: () => p('M8 42Q60 22 112 42Q112 84 82 84Q66 84 60 70Q54 84 38 84Q8 84 8 42Z', m('#3a4653')) + flat(e(37, 58, 13, 9, W) + e(83, 58, 13, 9, W)),
    warning: () => p('M60 10L114 106H6Z', m(Y)) + l('M60 42V72', N, 10) + flat(c(60, 90, 6, N)),
    stop: () => p('M38 8H82L112 38V82L82 112H38L8 82V38Z', m(D)) + flat(r(28, 50, 64, 20, 3, W)),
    lights: () => r(36, 6, 48, 108, 14, m('#3a4653')) + flat(c(60, 28, 13, D) + c(60, 60, 13, Y) + c(60, 92, 13, '#5fd68a')),
    cone: () => p('M48 12H72L94 98H26Z', m(O)) + flat(p('M43 38H77L82 58H38Z', W)) + r(10, 96, 100, 14, 4, m(O)),
    bomb: () => l('M78 42L88 32Q98 22 108 30', K, 6) + c(54, 72, 38, m('#3a4653')) + flat(c(40, 58, 8, '#ffffff66') + spark(108, 26, 14, O)),
    fire: flame,
    extinguisher: () => l('M60 34V20M46 20H80M50 26Q24 28 24 64', K, 6) + r(38, 36, 44, 76, 13, m(D)) + flat(r(46, 60, 28, 24, 3, W)),
    umbrella: () => l('M60 56V98A12 12 0 0 1 36 98', K, 7) + p('M8 60A52 48 0 0 1 112 60Q99 48 86 60Q73 48 60 60Q47 48 34 60Q21 48 8 60Z', m(V)),
    bandage: () => turn(-35, r(4, 40, 112, 40, 20, m('#eebf92')) + r(40, 40, 40, 40, 2, E) + flat(c(52, 52, 3, T) + c(68, 52, 3, T) + c(52, 68, 3, T) + c(68, 68, 3, T))),
    bug,
  },
  tools: {
    wrench: () => turn(40, p('M44 8V34L54 42V104A6 6 0 0 0 66 104V42L76 34V8L66 12V26H54V12Z', m(M))),
    hammer: () => at(2, 9, 0.94, turn(35, r(53, 34, 14, 80, 5, T) + p('M22 10H44V16H72Q96 14 106 40Q90 28 72 36H44V42H22Z', m(M)))),
    screwdriver: () => turn(40, r(47, 4, 26, 48, 9, m(D)) + p('M56 52H64V98L60 112L56 98Z', M)),
    magnifier: () => l('M76 76L106 106', K, 16) + c(48, 48, 38, Q) + l('M28 44Q32 28 48 26', W, 6),
    binoculars: () => r(44, 32, 32, 22, 3, N) + p('M22 14H48L54 74V100H8V74Z', m('#3a4653')) + p('M98 14H72L66 74V100H112V74Z', m('#3a4653')) + e(31, 98, 22, 9, Q) + e(89, 98, 22, 9, Q),
    scissors: () => l('M36 74L80 10M84 74L40 10', K, 14) + l('M36 74L80 10M84 74L40 10', S, 6) + c(28, 90, 15, 'none', ` stroke-width="15"`) + c(92, 90, 15, 'none', ` stroke-width="15"`) + c(28, 90, 15, 'none', ` style="stroke:${m(D)}" stroke-width="7"`) + c(92, 90, 15, 'none', ` style="stroke:${m(D)}" stroke-width="7"`),
    brush: () => turn(40, r(53, 6, 14, 54, 6, m(B)) + p('M48 72H72Q76 96 60 114Q44 96 48 72Z', O) + r(48, 56, 24, 16, 2, M)),
    pencil: () => turn(40, r(48, 4, 24, 18, 5, '#e88fb0') + p('M48 82H72L60 112Z', E) + r(48, 20, 24, 62, 0, m(Y)) + flat(p('M55 100H65L60 112Z', N))),
    broom: () => turn(30, l('M60 4V62', K, 13) + l('M60 4V62', T, 6) + p('M44 60H76L88 110H32Z', m(Y)) + l('M50 84L46 104M60 84V104M70 84L74 104', T, 4)),
    toolbox: () => l('M42 40V22H78V40', K, 8) + r(8, 40, 104, 64, 7, m(D)) + l('M8 64H112') + r(50, 56, 20, 18, 3, Y),
    gear: () => each([0, 45, 90, 135], (a) => turn(a, r(49, 8, 22, 104, 5, m(M)))) + flat(c(60, 60, 37, m(M))) + c(60, 60, 15, W),
    ruler: () => turn(-35, r(2, 40, 116, 40, 4, m(Y)) + l('M18 42V56M34 42V62M50 42V56M66 42V62M82 42V56M98 42V62', N, 4)),
    stamp: () => p('M52 36H68L74 70H46Z', m(T)) + c(60, 22, 16, m(T)) + r(22, 68, 76, 20, 5, N) + l('M28 94H92', D, 8) + l('M14 112H106'),
    funnel: () => p('M8 16H112L72 62V104L48 92V62Z', m(B)) + flat(p('M28 24H92L86 32H34Z', '#ffffff66')),
    sieve: () => p('M10 44H110Q106 92 60 92Q14 92 10 44Z', m(S)) + l('M30 50V76M45 50V86M60 50V88M75 50V86M90 50V76M20 64H100', M, 3) + l('M2 44H118') + flat(c(44, 104, 5, m(O)) + c(62, 110, 5, m(O)) + c(78, 103, 5, m(O)) + c(46, 28, 10, D) + c(72, 26, 11, D)),
    scale: () => l('M60 14V104M36 106H84M20 30H100', K, 7) + l('M20 30L6 68M20 30L34 68M100 30L86 68M100 30L114 68', K, 3.5) + p('M2 68H38A18 16 0 0 1 2 68ZM82 68H118A18 16 0 0 1 82 68Z', m(Y)),
    gauge: (o) => p('M6 90A54 54 0 0 1 114 90Z', W) + l('M20 80A40 40 0 0 1 38 54', G, 11) + l('M50 48A40 40 0 0 1 70 48', Y, 11) + l('M82 54A40 40 0 0 1 100 80', D, 11) + turn(-75 + 150 * upTo(o), l('M60 84V52', N, 7), 60, 84) + flat(c(60, 84, 9, N)),
    thermometer: (o) => p('M46 22A14 14 0 0 1 74 22V68A24 24 0 1 1 46 68Z', W) + flat(c(60, 88, 15, m(D)) + r(54, 72 - 50 * upTo(o), 12, 18 + 50 * upTo(o), 4, m(D))) + l('M86 28H98M86 44H98M86 60H98', K, 4),
    stopwatch: () => l('M92 28L102 18') + r(50, 4, 20, 18, 3, m(M)) + c(60, 66, 44, W) + p('M60 66V32A34 34 0 0 1 92 76Z', m(O)) + flat(c(60, 66, 6, N)),
    clock: () => c(60, 60, 50, m(W)) + l('M60 28V60L82 74', N, 7) + flat(c(60, 60, 5, D)),
    hourglass,
    bell: () => c(60, 100, 11, N) + l('M60 6V12', K, 9) + p('M60 12Q94 14 94 54Q94 76 106 92H14Q26 76 26 54Q26 14 60 12Z', m(Y)),
    megaphone: () => p('M26 68H44L50 104H34Z', N) + p('M12 46H36L90 16V98L36 70H12Z', m(O)) + l('M102 38L114 30M104 58H118M102 76L114 84'),
    flashlight: () => flat(p('M66 40L118 8V112L66 80Z', '#fde68a')) + r(6, 46, 44, 28, 6, m('#3a4653')) + p('M48 46L70 34V86L48 74Z', m('#3a4653')) + flat(r(20, 52, 14, 8, 3, D)),
    'switch-on': () => r(6, 32, 108, 56, 28, m(G)) + c(86, 60, 21, W),
    'switch-off': () => r(6, 32, 108, 56, 28, m(M)) + c(34, 60, 21, W),
    button: () => r(10, 72, 100, 36, 8, S) + p('M26 72V58A34 22 0 0 1 94 58V72Z', m(D)) + l('M42 54Q48 48 58 47', '#ffffff99'),
    lever: () => l('M56 84L84 26', K, 9) + p('M30 90A28 24 0 0 1 86 90Z', M) + r(12, 88, 96, 20, 5, N) + c(87, 20, 13, m(D)),
    ladder: () => { const d = 'M38 8L30 112M82 8L90 112M36 30H84M35 52H85M33 74H87M32 96H88'; return l(d, K, 13) + l(d, m(T), 6) },
    anchor: () => { const d = 'M60 32V104M38 48H82M14 74Q18 104 60 106Q102 104 106 74'; return l(d, K, 14) + l(d, m(STEEL), 7) + c(60, 20, 11, W) },
    magnet: () => p('M14 14H42V62A18 18 0 0 0 78 62V14H106V62A46 46 0 0 1 14 62Z', m(D)) + p('M14 14H42V34H14ZM78 14H106V34H78Z', W),
    trash: () => l('M46 22V12H74V22', K, 6) + p('M24 36H96L88 110H32Z', m(M)) + r(14, 22, 92, 13, 4, m(M)) + l('M46 52L48 94M60 52V94M74 52L72 94', W),
    bucket: (o) => l('M18 38A42 34 0 0 1 102 38', K, 4) + p('M14 38H106L94 110H26Z', S) + (upTo(o) ? flat(p(`M${26 - 12 * upTo(o)} ${110 - 70 * upTo(o)}H${94 + 12 * upTo(o)}L94 110H26Z`, wet(o, B))) : '') + p('M14 38H106L94 110H26Z') + at(0, 6, 0.98, spill(o)),
    wand: () => turn(45, r(53, 40, 14, 74, 5, N) + r(53, 40, 14, 16, 4, W)) + flat(spark(88, 28, 26, m(Y)) + spark(34, 22, 13, m(Y)) + spark(104, 74, 13, m(Y))),
    puzzle: () => p('M14 38H42A13 13 0 1 1 66 38H92V62A13 13 0 1 1 92 86V110H14Z', m(G)),
    brick: () => r(18, 26, 24, 18, 4, m(D)) + r(48, 26, 24, 18, 4, m(D)) + r(78, 26, 24, 18, 4, m(D)) + r(8, 40, 104, 60, 6, m(D)),
    crane: () => { const d = 'M30 110V16H108M30 42L56 16M12 110H48'; return l('M94 18V54', K, 4) + l(d, K, 14) + l(d, m(O), 7) + r(78, 54, 32, 28, 3, B) },
    hand: () => p('M38 60V26A8 8 0 0 1 54 26V18A8 8 0 0 1 70 18V26A8 8 0 0 1 86 28V40A8 8 0 0 1 100 42V78Q98 112 66 112Q46 112 36 94L16 68A8 8 0 0 1 28 56Z', m(SKIN)) + l('M54 28V54M70 28V54M86 38V56', '#b9805c', 4),
  },
  places: {
    house: () => r(76, 14, 14, 30, 2, M) + p('M20 52L60 18L100 52V108H20Z', E) + p('M4 60L60 10L116 60L106 70L60 30L14 70Z', m(D)) + r(48, 74, 24, 34, 2, T),
    shop: () => r(14, 36, 92, 74, 0, E) + r(24, 60, 30, 50, 2, T) + r(64, 60, 34, 28, 2, Q) + each([0, 1, 2, 3, 4], (i) => p(`M${8 + i * 20.8} 12H${28.8 + i * 20.8}V42A10.4 10 0 0 1 ${8 + i * 20.8} 42Z`, i % 2 ? W : m(G))),
    office: () => r(24, 8, 72, 102, 3, m('#7f95ab')) + flat(each([20, 40, 60], (y) => each([36, 54, 72], (x) => r(x, y, 12, 12, 2, '#fdeeb5')))) + r(50, 84, 20, 26, 1, N) + l('M8 110H112'),
    factory: () => l('M88 6Q74 0 62 8', M, 7) + p('M84 12H100L104 60H80Z', M) + p('M8 110V58L36 42V58L64 42V58H112V110Z', m('#c8694a')) + flat(each([20, 48, 76], (x) => r(x, 76, 16, 14, 2, '#fdeeb5'))),
    warehouse: () => p('M8 110V44L60 14L112 44V110Z', m(M)) + r(28, 58, 64, 52, 1, W) + l('M32 72H88M32 86H88M32 98H88', M, 4),
    hospital: () => r(14, 38, 92, 72, 4, W) + r(38, 8, 44, 44, 5, m(D)) + l('M60 18V42M48 30H72', W, 9) + r(48, 80, 24, 30, 1, Q) + flat(r(24, 60, 16, 14, 2, B) + r(80, 60, 16, 14, 2, B)),
    school: () => l('M60 32V6') + p('M60 6H84V20H60Z', m(D)) + p('M8 110V56H34L60 30L86 56H112V110Z', E) + c(60, 60, 10, W) + r(50, 82, 20, 28, 1, T) + flat(r(18, 70, 16, 16, 2, B) + r(86, 70, 16, 16, 2, B)),
    bank: () => p('M8 44L60 10L112 44Z', m('#b9c6d2')) + r(14, 44, 92, 8, 0, W) + each([20, 42, 66, 88], (x) => r(x, 53, 12, 40, 1, W)) + r(8, 94, 104, 14, 2, m('#b9c6d2')) + flat(c(60, 32, 6, Y)),
    castle: () => l('M18 28V8') + p('M18 8H38L32 15L38 22H18Z', D) + p('M10 110V28H26V40H38V28H50V56H70V28H82V40H94V28H110V110Z', m(M)) + p('M46 110V88A14 14 0 0 1 74 88V110Z', N),
    tent: () => l('M60 16V6') + p('M60 16L114 104H6Z', m(O)) + p('M60 46L82 104H38Z', N),
    bridge: () => l('M2 60Q18 48 28 22Q60 84 92 22Q102 48 118 60M44 48V66M60 54V66M76 48V66', K, 4) + l('M28 104V20M92 104V20', K, 14) + l('M28 104V20M92 104V20', m(D), 7) + l('M0 70H120', K, 9),
    road: () => p('M44 10H76L116 110H4Z', m(STEEL)) + l('M60 18V32M60 46V66M60 82V106', W, 6),
    crossroads: () => l('M60 8V114M40 112H80', K, 9) + p('M20 16H92V44H20L6 30Z', m(B)) + p('M28 54H100L114 68L100 82H28Z', m(O)),
    mountain: () => l('M46 24V4') + p('M46 4H66V17H46Z', D) + p('M4 104L46 24L70 66L82 48L116 104Z', m('#6f8f7a')) + p('M46 24L60 48L50 44L42 52L33 49Z', W),
    island: () => flat(p('M4 88Q32 78 60 88T116 88V102Q60 120 4 102Z', B)) + p('M24 90Q60 58 96 90Z', '#f1d9a0') + l('M58 76Q60 54 68 38', T, 8) + p('M68 38Q48 18 30 36Q52 32 68 38Q92 20 106 42Q86 36 68 38Q72 14 92 10Q92 28 68 38Z', m(G)),
    tree: () => r(52, 72, 16, 38, 3, T) + c(38, 56, 24, m(G)) + c(82, 56, 24, m(G)) + c(60, 36, 28, m(G)) + flat(c(60, 54, 24, m(G))),
    seedling: () => l('M60 100V52', G, 8) + p('M60 56Q24 56 22 24Q58 22 60 56Z', m(G)) + p('M60 66Q62 38 98 38Q96 68 60 66Z', m(G)) + p('M22 98H98L90 114H30Z', T),
    flower: () => l('M60 66V112M60 98Q80 96 86 80', G, 7) + each([0, 72, 144, 216, 288], (a) => turn(a, c(60, 22, 15, m('#e88fb0')), 60, 42)) + c(60, 42, 12, Y),
    door: () => doorway(r(26, 8, 68, 102, 3, m(T)) + c(80, 62, 5, Y) + l('M8 110H112')),
    'door-open': () => doorway(p('M26 8L66 22V118L26 110Z', m(T)) + c(56, 70, 4.5, Y) + l('M94 110H114M6 110H26')),
    maze: () => flat(r(8, 8, 104, 104, 6, W)) + l('M10 34H60V60H34V86H60M86 10V60H60M110 86H86V110', m(N), 8) + r(8, 8, 104, 104, 6),
    flag: () => l('M24 8V114', K, 8) + p('M26 14Q48 4 66 14T106 14V64Q86 74 66 64T26 64Z', m(D)),
    finish: () => l('M24 8V114', K, 8) + r(26, 12, 80, 54, 2, W) + flat(each([[26, 12], [66, 12], [46, 30], [86, 30], [26, 48], [66, 48]], ([x, y]) => r(x, y, 20, 18, 0, N))),
  },
  vehicles: {
    truck: () => p('M4 28H70V88H4Z', m(B)) + p('M70 46H94L114 68V88H70Z', W) + p('M80 54H92L102 68H80Z', Q) + wheel(28) + wheel(92),
    car: () => p('M8 84V62L26 56L40 34H78L94 56L112 62V84Z', m(D)) + p('M36 56L46 42H58V56ZM64 42H75L85 56H64Z', Q) + wheel(32, 86) + wheel(88, 86),
    ambulance: () => r(44, 20, 18, 14, 4, m(D)) + p('M4 32H78L92 54H114V88H4Z', W) + p('M70 40H76L85 54H70Z', Q) + l('M36 44V68M24 56H48', m(D), 9) + wheel(28) + wheel(92),
    bike: () => c(26, 80, 22) + c(94, 80, 22) + l('M26 80L46 44H80L94 80M46 44L60 80H26M60 80L82 44', m(D), 6) + l('M38 38H54M80 44L76 30H90', K, 6),
    train: () => l('M38 92L24 114M82 92L96 114M30 106H90', K, 6) + r(22, 8, 76, 86, 16, m(G)) + r(34, 24, 52, 28, 5, Q) + flat(c(40, 74, 7, Y) + c(80, 74, 7, Y)),
    plane: () => turn(-20, p('M56 54L38 26H52L76 54Z', m(B)) + p('M14 54L8 30H20L34 54Z', m(B)) + p('M8 62Q8 52 22 52H88Q112 52 114 64Q110 72 92 72H22Q8 72 8 62Z', W) + p('M54 64L30 104H46L78 64Z', m(B)) + l('M94 60H104', N)),
    ship: () => l('M60 66V8') + p('M64 12L98 54H64ZM56 22L30 54H56Z', W) + p('M8 66H112L96 100H24Z', m(T)) + l('M2 110Q17 100 32 110T62 110T92 110T118 108', B, 6),
    rocket: () => p('M46 86H74L60 118Z', O) + p('M36 62L16 84V100L38 88ZM84 62L104 84V100L82 88Z', m(D)) + p('M60 4Q88 28 86 88H34Q32 28 60 4Z', W) + c(60, 46, 12, Q),
    parachute: () => l('M8 50L48 88M34 50L52 88M86 50L68 88M112 50L72 88', K, 3.5) + p('M8 50A52 44 0 0 1 112 50Q99 42 86 50Q73 42 60 50Q47 42 34 50Q21 42 8 50Z', m(O)) + r(42, 86, 36, 28, 3, CARTON),
    balloon: () => l('M46 84L48 96M74 84L72 96', K, 3.5) + p('M60 6A40 40 0 0 1 100 46Q98 66 74 84H46Q22 66 20 46A40 40 0 0 1 60 6Z', m(D)) + flat(p('M60 9Q78 24 78 46Q76 68 66 82H54Q44 68 42 46Q42 24 60 9Z', W)) + r(44, 96, 32, 18, 4, T),
  },
  everyday: {
    coin: () => c(60, 60, 48, m(Y)) + c(60, 60, 34) + l('M46 38L60 58L74 38M60 58V84M46 62H74M46 72H74', N, 5),
    coins: () => each([92, 74, 56], (y) => p(`M8 ${y}V${y + 12}A28 10 0 0 0 64 ${y + 12}V${y}Z`, m(Y)) + e(36, y, 28, 10, m(Y))) + c(84, 46, 28, m(Y)) + c(84, 46, 17),
    bill: () => r(6, 30, 108, 60, 5, m('#8cc7a1')) + c(60, 60, 18, W) + flat(c(60, 60, 8, m(G)) + c(22, 60, 5, W) + c(98, 60, 5, W)),
    wallet: () => p('M10 32Q10 22 20 22H92V34H100Q110 34 110 44V94Q110 104 100 104H20Q10 104 10 94Z', m(T)) + r(76, 58, 36, 24, 6, Y),
    safe: () => l('M26 104V114M94 104V114', K, 10) + r(10, 10, 100, 92, 8, m(STEEL)) + r(24, 24, 72, 64, 4, S) + c(60, 56, 18, W) + l('M60 42V70M46 56H74', N),
    gift: () => p('M60 34Q28 32 32 14Q46 6 60 34Q74 6 88 14Q92 32 60 34Z', Y) + r(14, 48, 92, 62, 4, m(D)) + r(8, 34, 104, 20, 4, m(D)) + flat(r(52, 36, 16, 72, 0, Y)),
    trophy: () => l('M30 24H12Q12 54 38 56M90 24H108Q108 54 82 56', K, 6) + l('M60 72V92', K, 10) + p('M28 10H92V38Q90 70 60 72Q30 70 28 38Z', m(Y)) + r(34, 92, 52, 18, 4, T),
    medal: () => p('M32 6H54L66 46H46ZM88 6H66L54 46H74Z', B) + c(60, 76, 34, m(Y)) + flat(spark(60, 76, 22, W)),
    crown: () => p('M10 94L6 34L36 58L60 18L84 58L114 34L110 94Z', m(Y)) + flat(c(60, 76, 7, D) + c(34, 78, 5, B) + c(86, 78, 5, B)),
    target: () => c(60, 60, 50, W) + flat(c(60, 60, 40, m(D)) + c(60, 60, 27, W) + c(60, 60, 14, m(D))) + l('M62 58L104 14', K, 6) + p('M96 6L112 22L102 32L86 20Z', B),
    bulb: () => p('M60 8A38 38 0 0 1 84 76Q78 82 78 90H42Q42 82 36 76A38 38 0 0 1 60 8Z', m(Y)) + l('M50 88L48 58L60 66L72 58L70 88', T, 4) + r(42, 90, 36, 20, 6, M),
    star: () => p('M60 10L75 43L111 47L84 71L92 107L60 88L28 107L36 71L9 47L45 43Z', m(Y)),
    heart: () => heart(m(D)),
    bolt: () => p('M68 8L28 66H56L48 112L92 50H64Z', m(Y)),
    drop: () => drop(m(B)),
    sun: () => l('M60 4V18M60 102V116M4 60H18M102 60H116M20 20L30 30M90 90L100 100M20 100L30 90M90 30L100 20', m(O), 8) + c(60, 60, 28, m(Y)),
    moon: () => p('M76 10A52 52 0 1 0 110 82A44 44 0 0 1 76 10Z', m('#f3d98b')),
    rain: () => p('M32 74A22 22 0 0 1 28 32A30 30 0 0 1 86 26A24 24 0 0 1 88 74Z', m('#b9c6d2')) + l('M36 88L30 104M60 88L54 104M84 88L78 104', B, 7),
    snow: () => each([0, 60, 120], (a) => turn(a, l('M60 8V112M46 18L60 32L74 18M46 102L60 88L74 102', m('#6fb7e8'), 7))),
    ghost: () => p('M20 108V54A40 44 0 0 1 100 54V108L87 96L73 108L60 96L47 108L33 96Z', m(W)) + flat(e(46, 52, 6, 9, N) + e(74, 52, 6, 9, N) + e(60, 74, 7, 8, N)),
    turtle: () => r(20, 82, 20, 22, 8, '#8fc79a') + r(70, 82, 20, 22, 8, '#8fc79a') + c(102, 64, 14, '#8fc79a') + p('M8 90A46 52 0 0 1 100 90Z', m(G)) + l('M54 44V84M30 62L38 84M78 62L70 84', '#ffffffaa', 4) + flat(c(107, 60, 3.5, N)),
    snail: () => l('M96 46L90 26M106 46L112 26', K, 4) + p('M6 104Q10 88 30 90H84Q88 62 92 48A12 12 0 0 1 112 52Q112 104 88 106H8Z', '#e8cf9f') + c(48, 62, 34, m(O)) + l('M48 62A9 9 0 0 1 57 71A18 18 0 0 1 30 62A22 22 0 0 1 72 58', N, 4),
    rabbit: () => p('M40 52Q24 8 38 6Q54 8 54 50ZM80 52Q96 8 82 6Q66 8 66 50Z', m(W)) + c(60, 74, 36, m(W)) + flat(c(46, 70, 5, N) + c(74, 70, 5, N) + e(60, 82, 6, 4, '#e88fb0')) + l('M52 94Q60 100 68 94', N, 4),
    cat: () => p('M20 54L18 12L44 28H76L102 12L100 54Q106 108 60 108Q14 108 20 54Z', m(O)) + flat(e(43, 62, 5, 7, N) + e(77, 62, 5, 7, N) + p('M53 76H67L60 84Z', N)) + l('M46 88Q54 94 60 86Q66 94 74 88M6 70L26 74M6 88L26 84M114 70L94 74M114 88L94 84', N, 4),
    dog: () => p('M28 20Q60 6 92 20Q104 56 92 88Q78 110 60 110Q42 110 28 88Q16 56 28 20Z', m('#e0b27a')) + p('M28 20Q4 26 8 72Q24 74 32 44ZM92 20Q116 26 112 72Q96 74 88 44Z', T) + flat(c(45, 54, 5, N) + c(75, 54, 5, N) + e(60, 72, 10, 7, N)) + l('M60 78V86M46 88Q54 96 60 88Q66 96 74 88', N, 4),
    duck: () => p('M92 36L116 42L92 52Z', O) + p('M12 62Q26 78 48 68Q42 60 42 42A26 26 0 0 1 94 42Q94 56 86 64Q110 74 106 92Q102 108 60 108Q16 108 12 62Z', m(Y)) + flat(c(76, 36, 5, N)) + l('M50 84Q64 96 82 84', T, 4),
    bird: () => l('M46 96V112M58 96V112', K, 4) + p('M84 32L112 44L84 56Z', O) + p('M8 58Q30 58 38 40A25 25 0 0 1 88 42Q88 98 46 98Q16 98 8 58Z', m(B)) + p('M34 66Q54 60 66 70Q56 88 34 66Z', W) + flat(c(70, 38, 4.5, N)),
    coffee: () => l('M42 8Q36 18 42 28M62 8Q56 18 62 28', M) + l('M88 52H98A14 14 0 0 1 98 80H88', K, 7) + p('M16 40H90V84Q90 106 68 106H38Q16 106 16 84Z', m(W)) + flat(r(20, 44, 66, 10, 2, T)),
    glass: (o) => p('M22 14H98L88 108H32Z', W) + (upTo(o) ? flat(p(`M${33 - 8 * upTo(o)} ${104 - 82 * upTo(o)}H${87 + 8 * upTo(o)}L85 105H35Z`, wet(o, '#6fb7e8'))) : '') + spill(o),
    apple: () => l('M60 38Q58 22 68 10', T, 6) + p('M60 38Q84 22 100 42Q112 76 82 106Q70 112 60 106Q50 112 38 106Q8 76 20 42Q36 22 60 38Z', m(D)) + p('M68 20Q86 6 98 16Q88 32 68 20Z', G),
    meal: () => l('M44 34Q36 24 44 14M64 34Q56 24 64 14', M) + l('M74 46L104 8M88 46L116 14', T, 7) + p('M22 56Q26 38 44 42Q60 30 76 42Q94 38 98 56Z', W) + p('M8 56H112Q110 92 82 100V108H38V100Q10 92 8 56Z', m(D)) + l('M24 72Q42 80 60 72T96 72', W, 4),
    pill: () => turn(-40, r(6, 38, 108, 44, 22, W) + p('M60 38H92A22 22 0 0 1 92 82H60Z', m(D))),
    bed: () => l('M8 28V106M112 74V106', K, 8) + r(16, 54, 34, 20, 8, W) + p('M50 74Q56 52 80 54Q112 56 112 74Z', m(B)) + r(8, 72, 104, 20, 3, m(B)),
    seat: () => l('M28 100V112M92 100V112', K, 7) + r(28, 12, 64, 60, 12, m(B)) + p('M14 52H34V74H86V52H106V102H14Z', m(B)),
    ball: () => c(60, 60, 48, m(D)) + l('M15 52Q60 74 105 52M46 16Q32 60 50 104', W),
    dice: () => r(14, 14, 92, 92, 18, m(W)) + flat(each([[38, 38], [82, 38], [60, 60], [38, 82], [82, 82]], ([x, y]) => c(x, y, 8, N))),
    footprints: () => flat(p('M28 60Q14 32 34 24Q54 26 48 60ZM32 68H48Q48 86 40 86Q30 86 32 68ZM74 80Q66 50 84 42Q104 44 94 80ZM76 88H93Q93 106 85 106Q75 106 76 88Z', m(K))),
    chest: () => p('M10 54Q10 20 44 20H76Q110 20 110 54Z', m(T)) + r(10, 54, 100, 52, 4, m(T)) + r(48, 44, 24, 26, 4, Y),
    basket: () => l('M24 48Q60 -10 96 48', K, 6) + p('M8 48H112L98 108H22Z', m(CARTON)) + l('M34 58L40 98M60 58V98M86 58L80 98M16 76H104', T, 4),
    box: (o) => (levelOf(o, 0) > 0.4 ? c(40, 38, 14, B) + c(62, 32, 14, D) : '') + (levelOf(o, 0) ? c(82, 40, 14, G) : '') + p('M16 50H104V110H16Z', m(CARTON)) + p('M16 50L2 66H34L46 50ZM104 50L118 66H86L74 50Z', '#efc890'),
  },
}

// ---------------------------------------------------------------- faces: drawn in --e, on a robot's screen or a person's skin

const inEye = ' style="fill:var(--e)" stroke="none"', ring = ' style="stroke:var(--e)" stroke-width="3.8"'
const dots = (y = 45, rad = 4.5) => c(48, y, rad, 'none', inEye) + c(72, y, rad, 'none', inEye)
const f = (d) => l(d, 'var(--e)', 3.8)
const beside = (s) => at(88, -4, 0.3, s)
const FACES = {
  calm: () => dots() + f('M53 54Q60 59 67 54'),
  happy: () => f('M42 47Q48 39 54 47M66 47Q72 39 78 47M50 53Q60 63 70 53'),
  focus: () => dots(48) + f('M43 38H53M67 38H77M55 58H65'),
  worry: () => dots(48, 4) + f('M42 42L52 38M78 42L68 38M50 58Q55 52 60 57T70 57') + beside(drop('#5bb4e6')),
  alert: () => c(48, 45, 6.5, 'none', ring) + c(72, 45, 6.5, 'none', ring) + dots(45, 2) + c(60, 58, 2.5, 'none', inEye) + l('M98 13L101 3M104 18L112 11M106 26L116 25', D, 4),
  sleep: () => f('M42 47Q48 52 54 47M66 47Q72 52 78 47M57 56H63') + l('M98 18H108L98 30H108M110 2H117L110 10H117', K, 3.5),
  angry: () => dots(48) + f('M41 37L54 43M79 37L66 43M52 59Q60 52 68 59'),
  sad: () => dots(46) + f('M42 40L51 37M78 40L69 37M52 60Q60 53 68 60') + flat(p('M45 52Q51 61 45 63Q39 61 45 52Z', '#5bb4e6')),
  dead: () => f('M43 40L53 50M53 40L43 50M67 40L77 50M77 40L67 50M54 58H66'),
  dizzy: () => f('M48 45A3 3 0 0 1 51 48A6 6 0 0 1 42 45A7 7 0 0 1 55 44M72 45A3 3 0 0 1 75 48A6 6 0 0 1 66 45A7 7 0 0 1 79 44M52 58Q56 54 60 58T68 58'),
  think: () => dots(41, 4) + f('M42 34H52M68 32L78 35M55 57L65 55') + `<g stroke-width="8">${at(79, -3, 0.34, tint(W, THINGS.paper.thought()))}</g>`,
  wink: () => c(48, 45, 4.5, 'none', inEye) + f('M66 46Q72 41 78 46M51 54Q60 61 69 54'),
  talk: () => dots(43) + p('M51 52H69Q68 63 60 63Q52 63 51 52Z', 'none', inEye) + l('M104 38Q110 45 104 52M111 32Q120 45 111 58', K, 4),
  silent: () => dots(43) + r(43, 50, 34, 15, 4, W, ` stroke="${M}" stroke-width="1.5"`) + l('M55 53L65 62M65 53L55 62', D, 4),
  love: () => flat(at(37, 33, 0.18, heart('#ff7a90')) + at(61, 33, 0.18, heart('#ff7a90'))) + f('M51 55Q60 62 69 55') + beside(heart('#ff7a90')),
  proud: () => f('M42 45Q48 38 54 45M66 45Q72 38 78 45M49 53Q62 65 71 52') + `<g stroke-width="3">${spark(102, 17, 15, Y) + spark(113, 36, 7, Y)}</g>`,
}

// ---------------------------------------------------------------- who

const robot = () => l('M60 24V13') + flat(c(60, 10, 6, m(O)) + r(17, 38, 12, 20, 5, K) + r(91, 38, 12, 20, 5, K) + r(40, 100, 15, 16, 6, K) + r(65, 100, 15, 16, 6, K) + r(35, 74, 50, 34, 13, m(O)) + r(24, 22, 72, 50, 17, m(O)) + r(32, 30, 56, 34, 11, N))
const HAIR = {
  short: (h) => p('M36 43Q34 14 61 14Q87 14 84 43Q80 30 68 28Q50 34 36 43Z', h),
  long: (h) => p('M36 42Q34 14 60 14Q86 14 84 42Q72 38 63 26Q54 38 36 42Z', h),
  curly: (h) => each([[38, 32, 9], [46, 21, 10], [60, 16, 11], [74, 21, 10], [82, 32, 9]], ([x, y, k]) => c(x, y, k, h)),
  bun: (h) => c(60, 9, 9, h) + p('M36 41Q35 16 60 16Q85 16 84 41Q74 30 60 30Q46 30 36 41Z', h),
  thin: (h) => p('M37 48Q31 32 41 25Q41 38 37 48ZM83 48Q89 32 79 25Q79 38 83 48Z', h),
  none: () => '',
}
const NECK = { [SKIN]: '#e2a981', [DARK]: '#774a2f', [TAN]: '#c08a60' }
/** wear lies on the body, hat on the hair. */
const human = ({ hair = 'short', dye = '#54382c', skin = SKIN, top = B, wear = '', hat = '' } = {}) => flat((hair === 'long' ? p('M35 44Q32 13 60 13Q88 13 85 44L88 80H32Z', dye) : '') + p('M26 116Q26 72 60 72Q94 72 94 116Z', m(top)) + p('M51 56H69V72Q60 82 51 72Z', NECK[skin]) + wear + c(60, 42, 23, skin) + HAIR[hair](dye) + hat)
const coat = l('M26 116Q26 72 60 72Q94 72 94 116', K, 3)
/** draw, plus what differs from a person in blue: arm is the colour of a sleeve, eyes of the face. */
const WHO = {
  robot: { draw: robot, arm: O, eyes: '#9fe8ff' },
  drone: { draw: () => l('M14 22H54M66 22H106M34 22V34L46 42M86 22V34L74 42M46 76L38 96M74 76L82 96M28 98H48M72 98H92', K, 6) + flat(r(22, 26, 76, 52, 24, m(O)) + r(32, 30, 56, 36, 15, N)), arm: O, eyes: '#9fe8ff' },
  person: { draw: human },
  woman: { draw: () => human({ hair: 'long', dye: '#6b3f2a', top: TEAL }), arm: TEAL },
  man: { draw: () => human({ hair: 'curly', dye: '#4a3a38', skin: DARK, top: O }), arm: O, skin: DARK },
  friend: { draw: () => human({ hair: 'bun', dye: '#4a3a38', skin: TAN, top: '#e88fb0' }), arm: '#e88fb0', skin: TAN },
  elder: { draw: () => human({ hair: 'thin', dye: '#c9ced4', top: '#7f95ab', hat: c(51, 45, 8, 'none', ' stroke="#5b6b7a" stroke-width="2.5"') + c(69, 45, 8, 'none', ' stroke="#5b6b7a" stroke-width="2.5"') }), arm: '#7f95ab' },
  child: { draw: () => at(18, 34, 0.7, human({ top: Y })), face: [18, 34, 0.7], arm: Y },
  customer: { draw: (busy) => human({ top: '#7b8894' }) + (busy ? '' : l('M36 90Q26 92 23 84', '#7b8894', 10) + l('M13 88V82A10 10 0 0 1 33 82V88', K, 4) + p('M5 88H41L43 117H3Z', Y) + flat(at(14, 93, 0.15, heart(D)) + c(23, 73, 6, SKIN))), arm: '#7b8894' },
  worker: { draw: () => human({ top: O, wear: p('M38 80L42 116H50L48 75ZM82 80L78 116H70L72 75Z', '#fdeeb5'), hat: p('M34 34A26 25 0 0 1 86 34Z', Y) + r(29, 31, 62, 7, 3.5, Y) + r(55, 8, 10, 24, 3, '#dba91f') }), arm: O },
  support: { draw: () => human({ hair: 'long', top: TEAL }) + l('M36 40A24 25 0 0 1 84 40M38 50Q40 63 53 62', N, 4) + flat(r(30, 36, 11, 18, 4, N) + r(79, 36, 11, 18, 4, N)), arm: TEAL },
  doctor: { draw: () => human({ top: W, dye: '#5b4a42' }) + coat + l('M48 76Q46 96 60 96Q74 96 72 76M60 96V104', STEEL, 3.5) + flat(c(60, 106, 5, STEEL)), arm: W, line: true },
  guard: { draw: () => human({ top: '#3a5a8c', hat: p('M34 30Q34 10 60 10Q86 10 86 30Z', '#2c4468') + r(33, 27, 54, 8, 3, N) + c(60, 20, 5, Y), wear: p('M70 90H82V100L76 104L70 100Z', Y) }), arm: '#3a5a8c' },
  chef: { draw: () => human({ top: W }) + p('M42 30V20A11 11 0 0 1 44 0A17 13 0 0 1 76 0A11 11 0 0 1 78 20V30Z', W) + coat + flat(p('M48 74H72L60 88Z', D)), arm: W, line: true },
  courier: { draw: () => human({ top: G, hat: p('M37 34Q36 12 60 12Q84 12 83 34Z', '#24794a') + p('M56 29H98Q98 38 88 38H56Z', '#1b5f39') }), arm: G },
  boss: { draw: () => human({ top: '#3a4653', dye: '#5b4a42', wear: p('M48 74L60 98L72 74Z', W) + p('M57 78H63L66 98L60 106L54 98Z', D) }), arm: '#3a4653' },
  student: { draw: () => human({ top: V, hat: p('M40 22V34Q60 40 80 34V22L60 30Z', N) + p('M60 2L98 16L60 30L22 16Z', '#3a4653') }) + l('M92 18V36', Y, 3.5), arm: V },
  thief: { draw: () => human({ top: W, hair: 'none', wear: p('M31 88Q60 96 89 88L92 98Q60 106 28 98ZM27 108Q60 116 93 108L94 116H26ZM40 77Q60 86 80 77L85 81Q60 92 35 81Z', N), hat: p('M36 34Q34 10 60 10Q86 10 84 34Z', '#3a4653') + r(34, 29, 52, 8, 4, N) + r(37, 39, 46, 13, 6, N) + e(51, 45, 7, 5, SKIN) + e(69, 45, 7, 5, SKIN) }) + coat, arm: '#3a4653', skin: N },
  crowd: { draw: () => at(-6, 26, 0.62, human({ hair: 'long', dye: '#6b3f2a', top: TEAL })) + at(52, 26, 0.62, human({ hair: 'curly', dye: '#4a3a38', skin: DARK, top: O })) + at(17, 40, 0.68, human()), faces: [[-6, 26, 0.62], [52, 26, 0.62], [17, 40, 0.68]] },
  robots: { draw: () => at(-8, 18, 0.62, tint(V, robot())) + at(54, 18, 0.62, tint(TEAL, robot())) + at(19, 40, 0.68, robot()), faces: [[-8, 18, 0.62], [54, 18, 0.62], [19, 40, 0.68]], eyes: '#9fe8ff' },
}
/** A robot's head is wider. */
const PONDER_WIDE = { arms: ['M82 90Q116 102 101 74'], hands: [[95, 68]] }
const ACTS = {
  cheer: { arms: ['M38 86Q16 78 15 56', 'M82 86Q104 78 105 56'], hands: [[15, 52], [105, 52]] },
  wave: { arms: ['M82 88Q106 82 107 58'], hands: [[107, 54]] },
  point: { arms: ['M80 90H108'], hands: [[112, 90]] },
  ponder: { arms: ['M80 92Q108 104 92 74'], hands: [[84, 66]] },
}

// ---------------------------------------------------------------- the state something is in

const mark = (color, inside, edge = W) => (s) => s + at(77, 77, 1, c(20, 20, 18, color, ` stroke="${edge}" stroke-width="4"`) + inside)
const STATES = {
  ok: mark(G, tick(20, 20, 1.1)),
  bad: mark(D, cross(20, 20, 1.2)),
  warn: mark(Y, l('M20 10V22', N, 6) + flat(c(20, 30, 3.5, N))),
  unsure: mark(V, l('M13 15A7 7 0 1 1 22 21Q20 22 20 25', W) + flat(c(20, 32, 3, W))),
  locked: mark(N, l('M14 18V14A6 6 0 0 1 26 14V18', Y, 4) + flat(r(11, 18, 18, 13, 3, Y))),
  waiting: mark(W, l('M20 9V20L28 25', N, 4), N),
  new: (s) => s + flat(spark(100, 20, 22, O) + spark(78, 4, 9, O)),
  faint: (s) => `<g opacity=".28">${s}</g>`,
  broken: (s, who) => turn(who ? 10 : -9, s + (who ? '' : l('M70 16L52 46L70 58L46 98', K, 9) + l('M70 16L52 46L70 58L46 98', W, 4))) + l('M88 22Q78 14 88 6M104 28Q94 20 104 10', M),
  burning: (s) => s + at(2, 66, 0.46, flame()) + at(60, 66, 0.46, flame()) + at(28, 54, 0.56, flame()),
  crossed: (s) => s + l('M14 106L106 14', W, 15) + l('M14 106L106 14', D, 9),
  many: (s) => at(26, 0, 0.78, s) + at(13, 13, 0.78, s) + at(0, 26, 0.78, s),
  moving: (s) => at(20, 8, 0.84, s) + l('M4 40H20M0 62H16M4 84H20', K, 6),
  small: (s) => at(27, 50, 0.55, s),
}

// ---------------------------------------------------------------- words → picture

const ALL = Object.assign({}, ...Object.values(THINGS))
const SAME = {
  user: 'person', human: 'person', people: 'crowd', team: 'crowd', agent: 'robot', ai: 'robot', bot: 'robot', agents: 'robots', attacker: 'thief', hacker: 'thief', manager: 'boss', operator: 'support', police: 'guard', engineer: 'worker', client: 'customer', kid: 'child', delivery: 'courier',
  mail: 'letter', email: 'letter', envelope: 'letter', db: 'database', file: 'doc', document: 'doc', spreadsheet: 'table', chart: 'bars', graph: 'bars', growth: 'rising', decline: 'falling', image: 'photo', picture: 'photo', memo: 'note', list: 'checklist', todo: 'checklist', plan: 'blueprint', message: 'speech', chat: 'speech', idea: 'bulb', payment: 'card', invoice: 'receipt', pin: 'map', identity: 'badge',
  browser: 'window', website: 'window', screen: 'computer', pc: 'computer', monitor: 'computer', mobile: 'phone', smartphone: 'phone', cpu: 'chip', gpu: 'chip', ram: 'memory', storage: 'disk', wifi: 'router', webhook: 'hook', url: 'link', microphone: 'mic', voice: 'mic', sound: 'speaker', history: 'log', shell: 'terminal', satellite: 'antenna', parcel: 'package', llm: 'brain', model: 'neurons',
  security: 'shield', firewall: 'wall', error: 'warning', danger: 'warning', defect: 'bug', fix: 'wrench', repair: 'wrench', search: 'magnifier', watch: 'binoculars', settings: 'gear', filter: 'funnel', balance: 'scale', compare: 'scale', meter: 'gauge', speed: 'gauge', time: 'clock', timer: 'stopwatch', alarm: 'bell', notification: 'bell', announce: 'megaphone', delete: 'trash', magic: 'wand', build: 'crane', approve: 'stamp', approval: 'stamp', temperature: 'thermometer', plugin: 'puzzle', part: 'brick', write: 'pencil', edit: 'pencil', clean: 'broom',
  home: 'house', store: 'shop', company: 'office', building: 'office', forest: 'tree', plant: 'seedling', goal: 'finish', choice: 'crossroads', bicycle: 'bike', boat: 'ship', airplane: 'plane', launch: 'rocket', release: 'rocket', money: 'coins', cash: 'bill', price: 'coin', prize: 'trophy', award: 'medal', like: 'heart', power: 'bolt', electricity: 'bolt', water: 'drop', tea: 'coffee', food: 'meal', medicine: 'pill', random: 'dice', trace: 'footprints', treasure: 'chest', slow: 'turtle', fast: 'rabbit', night: 'moon', day: 'sun',
  smile: 'happy', worried: 'worry', surprised: 'alert', asleep: 'sleep', confused: 'dizzy', passed: 'ok', done: 'ok', failed: 'bad', lost: 'faint', gone: 'faint', wait: 'waiting', removed: 'crossed', forbidden: 'crossed', question: 'unsure', down: 'broken', grey: 'gray', yellow: 'amber',
}
const KINDS = Object.entries({ who: WHO, face: FACES, act: ACTS, thing: ALL, tone: TONES, state: STATES, level: LEVEL })
const kindOf = (word) => KINDS.find(([, list]) => Object.hasOwn(list, word))?.[0]
/** Every word a pic knows, by what it is for. */
export const picWords = () => Object.fromEntries(Object.entries({ who: WHO, face: FACES, act: ACTS, ...THINGS, colour: TONES, state: STATES, level: LEVEL }).map(([k, v]) => [k, Object.keys(v)]))

/** Words that have this in them or mean it, the closest first. */
export function searchPics(word) {
  const near = (n) => (n === word ? 0 : n.split('-').includes(word) ? 1 : n.startsWith(word) ? 2 : word.length > 2 && n.includes(word) ? 3 : 9)
  const names = [...KINDS.flatMap(([, list]) => Object.keys(list)).map((n) => [near(n), n]), ...Object.entries(SAME).map(([n, to]) => [near(n) + 0.5, to])].filter(([k]) => k < 9)
  return [...new Set(names.sort((a, b) => a[0] - b[0] || a[1].length - b[1].length).map(([, n]) => n))]
}

const HELD = 0.52
/** Things one holds up rather than in front. */
const UP = new Set(['sign', 'flag', 'finish', 'umbrella', 'balloon', 'megaphone', 'bell', 'wand', 'speech', 'prompt', 'thought', 'bulb', 'trophy', 'hammer', 'wrench', 'key'])

/** @returns {{svg?: string, problem?: string}} */
export function drawPic(value, { sign = '', id = '' } = {}) {
  const items = []
  let face, act, problem
  for (const given of value.toLowerCase().split(/[\s,+]+/).filter(Boolean)) {
    const word = !kindOf(given) && Object.hasOwn(SAME, given) ? SAME[given] : given, kind = kindOf(word), last = items.at(-1)
    if (kind === 'who' || kind === 'thing') items.push({ name: word, who: kind === 'who', states: [] })
    else if (kind === 'face') face = word
    else if (kind === 'act') act = word
    else if (kind && !last) problem ??= `pic="${value}": put "${given}" after what it belongs to`
    else if (kind === 'state') last.states.push(word)
    else if (kind) last[kind] = word
    else {
      const close = [...new Set([...searchPics(given), ...searchPics(given.slice(0, 3))])].slice(0, 8)
      problem ??= `pic="${value}": there is no "${given}".${close.length ? ` Close: ${close.join(', ')}.` : ''} \`talkboard pics\` lists the words`
    }
  }
  if (sign && !items.some((i) => i.name === 'sign')) items.push({ name: 'sign', states: [] })
  const main = items.find((i) => i.who) ?? items[0], rest = items.filter((i) => i !== main), things = rest.filter((i) => !i.who).sort((a, b) => (b.name === 'sign') - (a.name === 'sign'))
  if (!main) return { problem: problem ?? `pic="${value}" names no person, robot or thing` }
  if (rest.length > things.length) problem ??= `pic="${value}" has more than one who; give each an element of its own`
  if (things.length > (main.who ? 2 : 1)) problem ??= `pic="${value}" is too much for one picture: two things for a person or robot, one on a thing`
  if (!main.who && (face || act)) problem ??= `pic="${value}": only people and robots have a face and arms`

  const finish = (item, s) => item.states.reduce((d, state) => STATES[state](d, item.who), item.tone ? tint(TONES[item.tone], s) : s)
  const wide = (item) => (item.name === 'sign' && sign ? board(sign).width + 8 : 120)
  const thing = (item, x, y, k) => `<g${id ? ` id="${escape(id)}.${item.name}"` : ''} aria-label="${escape(item.name === 'sign' && sign ? sign : item.name)}">${at(x, y, k, finish(item, ALL[item.name]({ level: item.level, sign })))}</g>`
  let body, left = 0, right = 120
  if (main.who) {
    const { draw, arm: own = B, eyes, skin = SKIN, line, faces, face: place = [0, 0, 1] } = WHO[main.name]
    const sleeve = main.tone ? TONES[main.tone] : own
    const arm = (d) => (line ? l(d, K, 14) : '') + l(d, sleeve, 10)
    const hand = ([x, y]) => c(x, y, 7, eyes ? sleeve : skin, act === 'ponder' ? ' stroke-width="3"' : ' stroke="none"')
    const look = FACES[face ?? (act === 'ponder' ? 'think' : 'calm')]()
    body = draw(Boolean(things[1] || act)) + `<g style="--e:${eyes ?? N}">${each(faces ?? [place], (a) => at(...a, eyes ? look : at(15, 11.5, 0.75, look)))}</g>`
    const pose = act === 'ponder' && eyes ? PONDER_WIDE : ACTS[act]
    if (act && !faces) body += each(pose.arms, arm) + each(pose.hands, hand)
    else if (main.name === 'robot') body += (things[1] ? '' : arm('M38 84Q27 88 26 98')) + (things[0] ? '' : arm('M82 84Q93 88 94 98'))
    body = finish(main, body)
    for (const [i, held] of things.slice(0, 2).entries()) {
      const up = UP.has(held.name), side = i ? flip : (s) => s
      // The arm is mirrored for the other side, the thing is not: words and clocks would read backwards.
      body += side(arm(up ? 'M82 92Q104 96 108 80' : 'M80 88Q88 90 90 98')) + thing(held, i ? (up ? -20 : -18) : up ? 78 : 76, up ? 14 : 57, HELD) + side(hand(up ? [109, 76] : [89, 100]))
      if (i) left = -20
      else right = up ? Math.max(140, 78 + HELD * wide(held)) : 140
    }
  } else {
    right = wide(main)
    body = finish(main, ALL[main.name]({ level: main.level, sign }))
    if (things[0]) (body += thing(things[0], 52, 46, 0.62)), (right = Math.max(128, 52 + 0.62 * wide(things[0])))
  }
  const top = main.name === 'chef' ? -14 : 0
  return { problem, svg: `<svg class="tb-pic" viewBox="${left} ${top} ${right - left} ${120 - top}" style="--w:${right - left}" role="img" aria-label="${escape(value)}"><g stroke="${K}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" fill="none">${body}</g></svg>` }
}
