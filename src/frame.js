// Turns a board source (HTML, SVG or Mermaid text) into the document shown inside the sandboxed frame.
import { readFileSync } from 'node:fs'
import { extname, resolve } from 'node:path'
import { iconsIn } from './icons.js'

const escape = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c])
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml' }

/** Prepares a board file. Mermaid becomes a <pre class="mermaid">; local images are embedded, since a board is one file. */
export function readBoard(text, name = '', dir = '.') {
  if (/\.(mmd|mermaid)$/.test(name)) return `<pre class="mermaid">${escape(text)}</pre>`
  return text.replace(/^\s*<\?xml[^>]*\?>/, '').replace(/(<img\b[^>]*?\bsrc=)(["'])(?!data:|https?:|\/\/)(.+?)\2/gi, (_, head, q, src) => {
    const mime = MIME[extname(src).toLowerCase()]
    if (!mime) throw new Error(`Cannot embed ${src}: use one of ${Object.keys(MIME).join(' ')}`)
    return `${head}${q}data:${mime};base64,${readFileSync(resolve(dir, decodeURI(src))).toString('base64')}${q}`
  })
}

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"' }
export const titleOf = (source) => {
  const m = source.match(/<title[^>]*>([\s\S]*?)<\/title>/i) ?? source.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)
  return m ? m[1].replace(/<[^>]+>/g, '').replace(/&(amp|lt|gt|quot);/g, (e) => ENTITIES[e]).replace(/\s+/g, ' ').trim() : ''
}

/** Boards are pictures, not programs: only the scripts under `assets` may run, and nothing but its fonts can be fetched. */
export const policy = (assets) =>
  `default-src 'none'; script-src ${assets}; style-src 'unsafe-inline' ${assets}; img-src data:; font-src data: ${assets}; base-uri 'none'; form-action 'none'; frame-ancestors 'self'`

/** Slides look the same on every screen: they are laid out at this width, and the page around them shrinks or enlarges the whole. */
export const SLIDE_WIDTH = 1000
export const isSlides = (source) => /<tb-slide\b/i.test(source)

/** `small` is for the list of boards: a megabyte of fonts for each would not be seen there. */
export function frameHtml(source, prev = null, assets = '/assets', small = false) {
  const json = JSON.stringify({ source, prev, icons: iconsIn(source) }).replace(/</g, '\\u003c')
  const mermaid = /class\s*=\s*["']?[^"'>]*\bmermaid\b/.test(source) ? `<script src="${assets}/mermaid.js"></script>` : ''
  const d3 = /<tb-chart\b/i.test(source) || /<tb-chart\b/i.test(prev ?? '') ? `<script src="${assets}/d3.js"></script>` : ''
  const lang = /[\p{sc=Hiragana}\p{sc=Katakana}]/u.test(source) ? ' lang="ja"' : '' // Japanese line breaking needs it
  return `<!doctype html>
<html${lang}${isSlides(source) ? ' data-slides' : ''}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><base target="_blank">
<script type="application/json" id="tb-data">${json}</script>
${small ? '' : `<link rel="stylesheet" href="${assets}/fonts.css">`}<link rel="stylesheet" href="${assets}/board.css">${mermaid}${d3}<script type="module" src="${assets}/board.js"></script>
</head><body><div id="tb-board">${source}</div></body></html>`
}
