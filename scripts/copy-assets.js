import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'

mkdirSync('dist/board', { recursive: true })
mkdirSync('dist/icons', { recursive: true })
copyFileSync('node_modules/mermaid/dist/mermaid.min.js', 'dist/board/mermaid.js')
copyFileSync('node_modules/mermaid/LICENSE', 'dist/board/mermaid.LICENSE')
// One file: the second adds its layout to the d3 of the first.
for (const [to, from] of [['d3.js', 'dist/$.min.js'], ['d3.LICENSE', 'LICENSE']]) writeFileSync(`dist/board/${to}`, ['d3', 'd3-sankey'].map((name) => readFileSync(`node_modules/${name}/${from.replace('$', name)}`, 'utf8')).join('\n'))

// One typeface on every device. Japanese is BIZ UDPGothic, in files of some hundred characters each, of which a browser loads those a board needs.
// Letters and digits are DejaVu Sans. Marks that both scripts use, but at another width, are a family of their own: board.css leaves it out of Japanese.
const FONTS = 'node_modules/@fontsource'
const MARKS = 'U+2014, U+2018-201E, U+2022, U+2026, U+2032-2033'
const LETTERS = 'U+20-7E, U+A0-FF, U+131, U+152-153, U+2C6, U+2DA, U+2DC, U+300-301, U+303-304, U+308, U+2002, U+2009, U+200B, U+2013, U+2039-203A, U+20AC, U+2122, U+2212'
// Commas, stops and brackets keep the full width that Japanese is used to; those of the proportional face cling to the next word.
const STOPS = [...'、。，．・：；「」『』【】（）［］｛｝〈〉《》〔〕'].map((c) => c.codePointAt(0))
const within = (own) => STOPS.filter((c) => own.split(', ').some((r) => ((a, b = a) => a <= c && c <= b)(...r.slice(2).split('-').map((h) => parseInt(h, 16))))).map((c) => `U+${c.toString(16)}`).join(', ')
const faces = (pkg, family, part, range) => [400, 700].flatMap((weight) => [...readFileSync(`${FONTS}/${pkg}/${weight}.css`, 'utf8').matchAll(/url\(\.\/files\/([\w-]+\.woff2)\)[^;]*;\s*unicode-range: ([^;]+);/g)].filter(([, name]) => part.test(name)).flatMap(([, name, own]) => {
  const chars = typeof range === 'function' ? range(own) : range ?? own
  if (!chars) return []
  copyFileSync(`${FONTS}/${pkg}/files/${name}`, `dist/board/${name}`)
  return `@font-face { font-family: '${family}'; font-weight: ${weight}; font-display: swap; src: url(${name}) format('woff2'); unicode-range: ${chars}; }`
}))
writeFileSync('dist/board/fonts.css', [
  ...faces('dejavu-sans', 'talkboard letters', /-latin-\d/, LETTERS), ...faces('dejavu-sans', 'talkboard letters', /-(greek|cyrillic)-\d/), ...faces('dejavu-sans', 'talkboard marks', /-latin-\d/, MARKS),
  ...faces('biz-udpgothic', 'talkboard', /-(japanese|latin-ext)-/), ...faces('biz-udgothic', 'talkboard', /-japanese-/, within), // the later one wins
].join('\n'))
writeFileSync('dist/board/fonts.LICENSE', ['biz-udpgothic', 'biz-udgothic', 'dejavu-sans'].map((pkg) => `${pkg}\n\n${readFileSync(`${FONTS}/${pkg}/LICENSE`, 'utf8')}`).join('\n\n'))
copyFileSync('scripts/icons.LICENSE', 'dist/icons/LICENSE')

/** One set of icons as name → [width, height, drawing]. What a set has dropped (`hidden`) stays out, company logos among it: those are not ours to hand out. */
function read(prefix, keep = () => true, rename = (name) => name) {
  const { icons, aliases = {}, width = 16, height = 16 } = JSON.parse(readFileSync(`node_modules/@iconify-json/${prefix}/icons.json`, 'utf8'))
  const out = {}
  for (const [name, i] of Object.entries(icons)) if (!i.hidden && keep(name, icons)) out[rename(name)] = [i.width ?? width, i.height ?? height, i.body]
  for (const [name, { parent, ...turned }] of Object.entries(aliases)) if (out[rename(parent)] && !Object.keys(turned).some((k) => /Flip|rotate/.test(k)) && keep(name, icons)) out[rename(name)] ??= out[rename(parent)]
  return out
}
const PRODUCT = /xbox|playstation|nintendo|airpods|imac|ipad|vision-pro|bluetooth|serverless|burj/
const size = (name) => Number(name.match(/-(\d+)$/)?.[1])
const sets = {
  // Both are drawn on 24 units with a line of 2, so they mix.
  line: { ...read('tabler', (n) => !/^brand-|-filled$/.test(n) && !PRODUCT.test(n)), ...read('lucide', (n) => !PRODUCT.test(n)) },
  // The first has a drawing per size; the largest one is kept.
  color: {
    ...read('fluent-emoji-flat', (n, all) => !/-(light|medium|dark)$/.test(n) || !all[n.replace(/-(medium-light|medium-dark|light|medium|dark)$/, '')]), // people once, in yellow
    ...read('fluent-color', (n, all) => !Object.keys(all).some((m) => m.replace(/-\d+$/, '') === n.replace(/-\d+$/, '') && size(m) > size(n)), (n) => n.replace(/-\d+$/, '')),
  },
  flag: read('circle-flags', (n) => /^[a-z]{2}$/.test(n)),
  k8s: read('k8s'),
}
for (const [name, icons] of Object.entries(sets)) writeFileSync(`dist/icons/${name}.json`, JSON.stringify(icons))
