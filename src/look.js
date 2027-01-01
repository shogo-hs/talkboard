// Opens a board in the installed Chromium at a desktop and a phone width: screenshots, plus the problems board.js can measure.
import { existsSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { SLIDE_WIDTH } from './frame.js'

const NAMES = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge']
const PLACES = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
]
export const findBrowser = () =>
  process.env.TALKBOARD_BROWSER ?? [...(process.env.PATH ?? '').split(delimiter).flatMap((d) => NAMES.map((n) => join(d, n))), ...PLACES].find((p) => existsSync(p))

export const SCREENS = {
  pc: { viewport: { width: 1280, height: 800 } },
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
}

const SLIDES = { slides: { viewport: { width: SLIDE_WIDTH, height: 800 }, deviceScaleFactor: 2 } }

/** One line out of the pages of log that come with a browser that did not start: what it said itself, or else how it ended. */
const whyNot = (log) => {
  const said = [...log.matchAll(/\[err\] (.*\S)/g)].map((m) => m[1])
  const ended = log.match(/<process did exit: (.*)>/)?.[1]
  return (said.find((line) => line.includes('FATAL')) ?? said[0] ?? log.split('\n')[0].replace('browserType.launch: ', '') + (ended ? ` (${ended})` : '')).slice(0, 300)
}

export async function launch(options) {
  const executablePath = findBrowser()
  if (!executablePath) throw Object.assign(new Error('No Chrome or Chromium found (set TALKBOARD_BROWSER to its path)'), { code: 'NO_BROWSER' })
  const { chromium } = await import('playwright-core')
  // Without a display Chromium first tries the GPU, fails and switches; a screenshot taken at that moment is refused.
  return chromium.launch({ executablePath, args: ['--disable-gpu'], ...options }).catch((e) => {
    throw Object.assign(new Error(`${executablePath} did not start: ${whyNot(e.message)}. If a sandbox is around this command, run talkboard look outside it to have the board checked`), { code: 'NO_BROWSER' })
  })
}

export const drawn = (page) => page.waitForSelector('html[data-ready]', { state: 'attached', timeout: 20000 })

/** The drawing at the width of a phone, or of a slide, as HTML that needs no scripts. */
export async function takeStill(url, slides) {
  const browser = await launch()
  try {
    const page = await browser.newPage(slides ? SLIDES.slides : SCREENS.phone)
    await page.goto(url)
    await drawn(page)
    return await page.evaluate(() => globalThis.talkboardStill())
  } finally {
    await browser.close()
  }
}

/** `url` must show a board document at the top level. Returns { pc: { files, problems, objects }, phone: … }, or for slides one entry with a 1920×1080 file for each. */
export async function look(url, out, { dark = false, slides = false } = {}) {
  const browser = await launch()
  try {
    const entries = await Promise.all(Object.entries(slides ? SLIDES : SCREENS).map(async ([name, screen]) => {
      const page = await browser.newPage({ ...screen, colorScheme: dark ? 'dark' : 'light' })
      await page.goto(url)
      await drawn(page)
      const height = await page.evaluate(() => document.documentElement.scrollHeight)
      await page.setViewportSize({ width: screen.viewport.width, height: Math.min(Math.max(height, 200), 8000) })
      const report = await page.evaluate(() => globalThis.talkboardCheck())
      const files = []
      const shoot = (what, path) => what.screenshot({ path }).then(() => files.push(path))
      if (!slides) await shoot(page, `${out}-${name}.png`)
      else for (const [i, slide] of (await page.locator('tb-slide').all()).entries()) await shoot(slide, `${out}-${i + 1}.png`)
      return [name, { files, ...report }]
    }))
    return Object.fromEntries(entries)
  } finally {
    await browser.close()
  }
}
