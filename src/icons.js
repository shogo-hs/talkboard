// icon="database" on a board. Everything here may be handed out; company logos come only from a pack the person installed.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { home } from './store.js'

/** Made by scripts/copy-assets.js. A name without a prefix is a line icon, which takes the colour of the words. */
const SETS = ['line', 'color', 'flag', 'k8s']
const cache = new Map()
/** A file that is not there is looked for again next time, so installing the logos needs no restart. */
const read = (file) => {
  if (!cache.has(file)) try {
    cache.set(file, JSON.parse(readFileSync(file, 'utf8')))
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
  return cache.get(file)
}
const set = (name) => read(join(import.meta.dirname, '..', 'dist', 'icons', `${name}.json`)) ?? {}
const logos = () => read(join(home(), 'node_modules/@iconify-json/logos/icons.json'))
const own = (o, k) => (o && Object.hasOwn(o, k) ? o[k] : undefined)
const url = ([w, h, body]) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${w} ${h}">${body}</svg>`)}`
const full = (kind, name) => (kind === 'line' ? name : `${kind}:${name}`)

/** Names that have the word in them, the closest first. */
export function searchIcons(word, kinds = [...SETS, 'logo']) {
  const near = (n) => (n === word ? 0 : n.split('-').includes(word) ? 1 : n.split('-').some((p) => p.startsWith(word)) ? 2 : 9)
  return kinds.flatMap((kind) => Object.keys(kind === 'logo' ? logos()?.icons ?? {} : set(kind)).filter((n) => near(n) < 9).sort((a, b) => near(a) - near(b) || a.length - b.length).map((n) => (kind === 'logo' ? n : full(kind, n))))
}

function find(ref) {
  const [kind, name] = ref.includes(':') ? ref.split(':') : ['line', ref]
  const icon = SETS.includes(kind) && own(set(kind), name)
  if (icon) return { url: url(icon), kind }
  const pack = kind === 'line' && logos()
  // "slack" is the word mark in this pack and "slack-icon" the sign; the sign is what fits beside a name.
  const logo = pack && (own(pack.icons, `${name}-icon`) ?? own(pack.icons, name))
  if (logo) return { url: url([logo.width ?? pack.width, logo.height ?? pack.height, logo.body]), kind: 'logo' }
  if (!SETS.includes(kind)) return { problem: `There is no icon "${ref}": the prefixes are color: flag: k8s:` }
  const near = [...new Set(name.split('-').filter((w) => w.length > 1).flatMap((w) => searchIcons(w.slice(0, 5), kind === 'line' ? ['line', 'color', 'logo'] : [kind]).slice(0, 6)))].slice(0, 12)
  return { problem: `There is no icon "${ref}".${near.length ? ` Close: ${near.join(', ')}.` : ''}${kind !== 'line' || pack ? '' : ` If it is a company logo, those come from a separate pack: npm install --prefix "${home()}" @iconify-json/logos`}` }
}

/** Every icon name in a board source, with its picture or what is wrong with it. */
export const iconsIn = (source) => Object.fromEntries([...new Set([...source.matchAll(/\sicon\s*=\s*["']?([\w:-]+)/g)].map((m) => m[1]))].map((name) => [name, find(name)]))
