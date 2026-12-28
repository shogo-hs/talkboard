import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'

mkdirSync('dist/board', { recursive: true })
mkdirSync('dist/icons', { recursive: true })
copyFileSync('node_modules/mermaid/dist/mermaid.min.js', 'dist/board/mermaid.js')
copyFileSync('node_modules/mermaid/LICENSE', 'dist/board/mermaid.LICENSE')
// One file: the second adds its layout to the d3 of the first.
for (const [to, from] of [['d3.js', 'dist/$.min.js'], ['d3.LICENSE', 'LICENSE']]) writeFileSync(`dist/board/${to}`, ['d3', 'd3-sankey'].map((name) => readFileSync(`node_modules/${name}/${from.replace('$', name)}`, 'utf8')).join('\n'))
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
