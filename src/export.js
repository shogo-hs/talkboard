// Turns a board into one HTML file that needs neither talkboard nor the network.
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { frameHtml, isSlides, SLIDE_WIDTH } from './frame.js'
import { withoutTraces } from './traces.js'

const ROOT = join(import.meta.dirname, '..')
const read = (name) => readFileSync([join(ROOT, 'dist', 'board', name), join(ROOT, 'board', name)].find(existsSync))
const url = (type, body) => `data:${type};base64,${Buffer.from(body).toString('base64')}`
const PHONE = 390

/** The font files that hold at least one character of `text`. Letters always: charts write numbers of their own, and a few words, which are in the drawing or else in their code. */
function fonts(text) {
  const char = (n) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ' ')
  const chars = new Set([...text.replace(/&#x([\da-f]+);?|&#(\d+);?|\\([\da-f]{2,6})/gi, (_, hex, dec, css) => char(parseInt(hex ?? dec ?? css, dec ? 10 : 16)))].map((c) => c.codePointAt(0)))
  return read('fonts.css').toString().split('\n').filter((face) => {
    if (/letters|marks/.test(face)) return true // also those of other scripts: the height of a line comes from the last one
    const ranges = face.match(/unicode-range: ([^;]+)/)[1].split(', ').map((r) => r.slice(2).split('-').map((h) => parseInt(h, 16)))
    return [...chars].some((c) => c > 0xff && ranges.some(([a, b = a]) => a <= c && c <= b))
  }).map((face) => face.replace(/url\(([^)]+)\)/, (_, name) => `url(${url('font/woff2', read(name))})`)).join('\n')
}

/** What a file of ours starts with, so that the command can tell it from somebody's own before it writes over it. */
export const MARK = '<!doctype html>\n<!-- Drawn with talkboard'

/**
 * `still` is the board as drawn on a phone, from `talkboardStill` in the frame: what a viewer that runs no scripts shows, such as a preview in a mail or chat app.
 * `kept` counts the pictures that may still say where they were taken.
 */
export function exportHtml(drawn, title, still = '') {
  const { source, kept } = withoutTraces(drawn)
  still = withoutTraces(still).source
  const nonce = randomBytes(16).toString('base64')
  const html = frameHtml(source), slides = isSlides(source)
  const { icons } = JSON.parse(html.match(/id="tb-data">([^\n]*)<\/script>/)[1])
  for (const icon of Object.values(icons)) delete icon.problem // names a folder of this machine
  const json = (v) => JSON.stringify(v).replace(/</g, '\\u003c')
  const kit = Object.fromEntries(['board.js', 'arrows.js', 'charts.js', 'pics.js', 'route.js'].map((name) => [`tb/${name}`, url('text/javascript', read(name).toString().replace(/(from ')\.\//g, '$1tb/'))]))
  const used = (name) => html.includes(`/assets/${name}.js"`)
  const kitCss = `${fonts(source + (still || read('charts.js')))}\n${read('board.css')}`
  const licences = `Drawn with talkboard, https://github.com/shogo-hs/talkboard\n\n${[join(ROOT, 'LICENSE'), join(ROOT, 'dist/board/fonts.LICENSE'), join(ROOT, 'dist/icons/LICENSE'), ...['d3', 'mermaid'].filter(used).map((n) => join(ROOT, 'dist/board', `${n}.LICENSE`))].map((f) => readFileSync(f, 'utf8')).join('\n\n')}`.replace(/--/g, '- -')
  // The same document that the server sends to the frame, with its files in it instead of their addresses. The fonts and the style are put back by the page, which has them anyway.
  const inner = html.replace(/<script type="application\/json" id="tb-data">[^\n]*/, () => `<script type="application/json" id="tb-data">${json({ source: '', prev: null, icons })}</script>`)
    .replace(/<link rel="stylesheet" href="\/assets\/fonts.css"><link rel="stylesheet" href="\/assets\/board.css">/, () => '<!--kit--><style>.tb-hover { outline: none; } .tb-live [data-tb] { cursor: auto; }</style>')
    .replace(/<script src="\/assets\/(mermaid|d3)\.js"><\/script>/g, (_, n) => `<script nonce="${nonce}" src="${url('text/javascript', read(`${n}.js`))}"></script>`)
    .replace('<script type="module" src="/assets/board.js"></script>', () => `<script type="importmap" nonce="${nonce}">${json({ imports: kit })}</script><script type="module" nonce="${nonce}">globalThis.mermaid?.initialize({ startOnLoad: false }); await Promise.allSettled([...document.fonts].map((f) => f.load())); await import('tb/board.js')</script>`)
  const file = `<!doctype html>
<!-- ${licences} -->
<html${html.match(/<html([^>]*)>/)[1]}><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}' 'strict-dynamic'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=${slides ? SLIDE_WIDTH : PHONE}"><meta name="referrer" content="no-referrer"><title>${title.replace(/[&<]/g, (c) => ({ '&': '&amp;', '<': '&lt;' })[c])}</title><base target="_blank">
<style id="tb-export-kit">${kitCss}</style>${used('mermaid') ? '<style>:root:not(.live) { color-scheme: light; }</style>' : ''}
<script nonce="${nonce}">document.documentElement.classList.add('live')</script><style>html.live { color-scheme: light dark; height: 100%; } html.live > body { background: light-dark(#fff, #1b1f24); } .live > body > :not(iframe) { display: none !important; }</style>
</head><body>${still || '<p>To see this board, open the file in a browser that runs scripts.</p>'}
<script type="application/json" id="tb-export-live">${json(inner)}</script>
<script nonce="${nonce}">
const page = document.documentElement, view = document.querySelector('meta[name=viewport]'), phone = view.content
const frame = document.createElement('iframe'), still = document.body.firstElementChild
still.remove() // its styles are meant for the board, not for the frame around it
const late = setTimeout(() => { // a browser too old for the script, say
  frame.replaceWith(still)
  view.content = phone
  page.classList.remove('live')
  page.dataset.shown = 'still'
}, 15000)
addEventListener('message', ({ source, data }) => {
  if (source !== frame.contentWindow || data?.tb !== 1 || data.type !== 'ready') return
  clearTimeout(late)
  page.dataset.shown = 'live'
})
const fit = () => {
  const w = page.clientWidth, h = innerHeight, scale = ${slides} ? Math.min(w / ${SLIDE_WIDTH}, Math.max(1, h / 650)) : 1
  frame.style.cssText = \`position:fixed;inset:0;border:0;transform-origin:0 0;width:\${100 / scale}%;height:\${100 / scale}%\${${slides} ? \`;transform:scale(\${scale})\` : ''}\`
}
view.content = 'width=device-width, initial-scale=1'
frame.sandbox = 'allow-scripts allow-popups'
frame.title = document.title
frame.srcdoc = JSON.parse(document.getElementById('tb-export-live').textContent).replace('<!--kit-->', () => '<style>' + document.getElementById('tb-export-kit').textContent + '</style>')
fit()
addEventListener('resize', fit)
new ResizeObserver(fit).observe(page) // the window may have no height yet when the file starts, and not every browser says so later
document.body.append(frame)
</script></body></html>`
  return { html: file, kept }
}
