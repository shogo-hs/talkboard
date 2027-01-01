// Prints a board to PDF with the installed Chromium: text stays text, and lines stay sharp at any size.
import { existsSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { frameHtml, isSlides, policy } from './frame.js'
import { drawn, launch, SCREENS } from './look.js'
import { Refused } from './store.js'
import { withoutTraces } from './traces.js'

const ROOT = join(import.meta.dirname, '..')
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' }
/** The last line of a PDF of ours, so that the command can tell it from somebody's own before it writes over it. */
export const PDF_MARK = '% Drawn with talkboard\n'

// Each slide fills a page. `contain` keeps what is too tall for its slide from being moved to a page of its own.
const PAGES = `#tb-board#tb-board { width: 960px; margin: 0; padding: 0; } #tb-board > :not(tb-slide, svg, .tb-label) { display: none; }
tb-slide { contain: size; overflow: hidden; margin: 0 !important; box-shadow: none !important; } tb-slide::before { content: none !important; } tb-slide ~ tb-slide { break-before: page; }`

/** The paper is measured in whole dots of 1/300 inch: 8 px are 25 of them. A page that is rounded down spills over to another. */
function paper(height) {
  const scale = Math.floor(160 * Math.min(1, 19200 / height)) / 160 // some viewers open nothing longer than 200 inches
  return { scale, width: `${1280 * scale}px`, height: `${Math.ceil((height * scale) / 8) * 8}px` }
}

async function print(source, title) {
  const slides = isSlides(source)
  const html = frameHtml(withoutTraces(source).source).replace('</head>', () => `<style>${slides ? PAGES : ''}</style></head>`)
  const browser = await launch().catch((e) => {
    throw e.code === 'NO_BROWSER' ? new Refused(501, `A PDF needs Chrome or Chromium where the server of talkboard runs: ${e.message.split('. If a sandbox')[0]}`) : e
  })
  try {
    const page = await browser.newPage({ viewport: slides ? { width: 960, height: 540 } : SCREENS.pc.viewport, colorScheme: 'light' })
    // Nothing but these files can be reached. As in the frame on the page, scripts of the board do not run.
    await page.route('**', (route) => {
      const url = new URL(route.request().url()), asset = url.host === 'board' && url.pathname.match(/^\/assets\/([\w.-]+)$/)?.[1]
      if (url.href === 'http://board/') return route.fulfill({ contentType: 'text/html; charset=utf-8', headers: { 'content-security-policy': `${policy('http://board/assets/')}; sandbox allow-scripts` }, body: html })
      const path = asset && ['dist/board', 'board'].map((d) => join(ROOT, d, asset)).find((p) => existsSync(p))
      return path ? route.fulfill({ contentType: TYPES[extname(asset)] ?? 'text/plain', headers: { 'access-control-allow-origin': '*' }, body: readFileSync(path) }) : route.abort()
    })
    await page.goto('http://board/')
    await drawn(page)
    await page.emulateMedia({ media: 'screen' })
    const height = await page.evaluate((name) => {
      document.title = name
      return Math.ceil(document.getElementById('tb-board').getBoundingClientRect().bottom)
    }, title)
    // 1280 x 720 px are 13.33 x 7.5 inches, the size of a slide in PowerPoint.
    const pdf = await page.pdf({ printBackground: true, ...(slides ? { scale: 4 / 3, width: '1280px', height: '720px' } : paper(height)) })
    return Buffer.concat([pdf, Buffer.from(`\n${PDF_MARK}`)])
  } finally {
    await browser.close()
  }
}

let last = Promise.resolve()
/** One browser at a time, however many ask. */
export const boardPdf = (source, title) => (last = last.catch(() => {}).then(() => print(source, title)))
