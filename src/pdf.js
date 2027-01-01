// Prints a board to PDF with the installed Chromium: text stays text, and lines stay sharp at any size.
import { existsSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { frameHtml, policy } from './frame.js'
import { drawn, launch, SCREENS } from './look.js'
import { Refused } from './store.js'
import { withoutTraces } from './traces.js'

const ROOT = join(import.meta.dirname, '..')
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' }
/** The last line of a PDF of ours, so that the command can tell it from somebody's own before it writes over it. */
export const PDF_MARK = '% Drawn with talkboard\n'

// Each slide fills a page, also when something is around it. What is not a slide takes no room, but is still there: gradients may be kept in it.
// `contain` makes a slide one piece. Without it, what is too tall for the slide would move to a page of its own.
const PAGES = `#tb-board#tb-board:has(tb-slide) { width: 960px; margin: 0; padding: 0; }
#tb-board :has(tb-slide) { display: contents !important; }
:is(#tb-board, #tb-board *):has(tb-slide) > :not(tb-slide, :has(tb-slide), #tb-lines, .tb-label) { position: absolute !important; left: 0; top: 0; width: 0 !important; height: 0 !important; min-width: 0 !important; min-height: 0 !important; padding: 0 !important; border: 0 !important; overflow: hidden !important; }
tb-slide { contain: size; overflow: hidden; margin: 0 !important; box-shadow: none !important; break-before: page; } tb-slide::before { content: none !important; }`

const browserFor = async () => {
  try {
    // A board may come from anywhere, and here it is not the person's own browser that opens it. In most containers Chromium cannot start with its sandbox.
    return await launch({ chromiumSandbox: true }).catch(() => launch())
  } catch (e) {
    throw e.code === 'NO_BROWSER' ? new Refused(501, `A PDF needs Chrome or Chromium where the server of talkboard runs: ${e.message.split('. If a sandbox')[0]}`) : e
  }
}

/** Runs in the page. Paper has other rules than a window: `vh` is the height of the page, and a board may bring rules for paper of its own. */
function forPaper(title) {
  document.title = title
  const root = document.getElementById('tb-board')
  const fixed = (css) => css.replace(/@page\b[^{]*\{[^}]*\}/gi, '').replace(/([\d.]+)[dsl]?vh\b/gi, (_, n) => `${n * innerHeight / 100}px`)
  for (const el of root.querySelectorAll('style')) el.textContent = fixed(el.textContent)
  for (const el of root.querySelectorAll('[style*="vh" i]')) el.setAttribute('style', fixed(el.getAttribute('style')))
  if (root.querySelector('tb-slide')) return null
  const hidden = Math.max(0, ...[...root.querySelectorAll('*')].filter((el) => /auto|scroll/.test(getComputedStyle(el).overflowX)).map((el) => el.scrollWidth - el.clientWidth))
  return { hidden, width: innerWidth, height: Math.ceil(root.getBoundingClientRect().top + Math.max(root.offsetHeight, root.scrollHeight)) }
}

async function print(browser, source, title) {
  const html = frameHtml(withoutTraces(source).source).replace('</head>', () => `<style>${PAGES}</style></head>`)
  const open = async (viewport) => {
    const page = await browser.newPage({ viewport, colorScheme: 'light' })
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
    return { page, size: await page.evaluate(forPaper, title) }
  }
  const { viewport } = SCREENS.pc
  let { page, size } = await open(viewport)
  // Nobody can scroll sideways on paper: the board is drawn on a screen so wide that nothing is hidden.
  for (let tries = 0; size?.hidden > 1 && tries < 3 && size.width < 10000; tries++) {
    const width = size.width + size.hidden
    await page.close()
    ;({ page, size } = await open({ ...viewport, width }))
  }
  // 1280 x 720 px are 13.33 x 7.5 inches, the size of a slide in PowerPoint.
  if (!size) return page.pdf({ printBackground: true, scale: 4 / 3, width: '1280px', height: '720px' })
  // One piece, or a rule of the board could break it over several pages.
  await page.addStyleTag({ content: `#tb-board#tb-board { contain: size; width: ${size.width}px; height: ${size.height}px; min-height: 0; max-height: none; margin-block: 0; overflow: hidden; }` })
  // Some viewers open nothing longer than 200 inches. Paper is measured in whole dots of 1/300 inch, and 8 px are 25 of them: rounded down, a page would spill over to another.
  const scale = Math.max(0.1, Math.floor(160 * Math.min(1, 19200 / Math.max(size.width, size.height))) / 160), [width, height] = [size.width, size.height].map((px) => `${Math.ceil((px * scale) / 8) * 8}px`)
  return page.pdf({ printBackground: true, scale, width, height })
}

const LIMIT = 60_000
async function make(source, title) {
  const browser = await browserFor()
  let late = false
  const timer = setTimeout(() => ((late = true), browser.close().catch(() => {})), LIMIT)
  try {
    return Buffer.concat([await print(browser, source, title), Buffer.from(`\n${PDF_MARK}`)])
  } catch (e) {
    throw new Refused(500, `The PDF could not be made: ${late ? `it took longer than ${LIMIT / 1000} seconds` : e.message.split('\n')[0]}`)
  } finally {
    clearTimeout(timer)
    await browser.close()
  }
}

let last = Promise.resolve()
/** One browser at a time, however many ask. */
export const boardPdf = (source, title) => (last = last.catch(() => {}).then(() => make(source, title)))
