// icon="database" on a board: line icons come with talkboard, company logos only from a pack the person installed.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { home } from './store.js'

const packs = new Map()
/** A pack that is not there is looked for again next time, so installing one needs no restart. */
const pack = (file) => {
  if (!packs.has(file)) try {
    packs.set(file, JSON.parse(readFileSync(file, 'utf8')))
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
  return packs.get(file)
}
const own = (o, k) => (o && Object.hasOwn(o, k) ? o[k] : undefined)
const url = (w, h, body, attrs = '') => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${w} ${h}"${attrs}>${body}</svg>`)}`

function find(name) {
  const lines = pack(new URL('../dist/icons.json', import.meta.url))
  const line = own(lines, name)
  if (line) return { url: url(24, 24, line) }
  const logos = pack(join(home(), 'node_modules/@iconify-json/logos/icons.json'))
  // "slack" is the word mark in this pack and "slack-icon" the sign; the sign is what fits beside a name.
  const logo = own(logos?.icons, `${name}-icon`) ?? own(logos?.icons, name)
  if (logo) return { url: url(logo.width ?? logos.width, logo.height ?? logos.height, logo.body), logo: true }
  const near = [...Object.keys(lines ?? {}), ...Object.keys(logos?.icons ?? {})].filter((n) => name.split('-').some((w) => w.length > 2 && n.split('-').some((p) => p.startsWith(w.slice(0, 5))))).slice(0, 8)
  return { problem: `There is no icon "${name}".${near.length ? ` Close: ${near.join(', ')}.` : ''}${logos ? '' : ` If it is a company logo, those come from a separate pack: npm install --prefix "${home()}" @iconify-json/logos`}` }
}

/** Every icon name in a board source, with its picture or what is wrong with it. */
export const iconsIn = (source) => Object.fromEntries([...new Set([...source.matchAll(/\sicon\s*=\s*["']?([\w-]+)/g)].map((m) => m[1]))].map((name) => [name, find(name)]))
