// Opens a board in the installed Chromium at a desktop and a phone width: screenshots, plus the problems board.js can measure.
import { existsSync } from 'node:fs'
import { delimiter, join } from 'node:path'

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

/** `url` must show a board document at the top level. Returns { pc: { file, problems, objects }, phone: … }. */
export async function look(url, out, { dark = false } = {}) {
  const executablePath = findBrowser()
  if (!executablePath) throw Object.assign(new Error('No Chrome or Chromium found (set TALKBOARD_BROWSER to its path)'), { code: 'NO_BROWSER' })
  const { chromium } = await import('playwright-core')
  // Without a display Chromium first tries the GPU, fails and switches; a screenshot taken at that moment is refused.
  const browser = await chromium.launch({ executablePath, args: ['--disable-gpu'] })
  try {
    const entries = await Promise.all(Object.entries(SCREENS).map(async ([name, screen]) => {
      const page = await browser.newPage({ ...screen, colorScheme: dark ? 'dark' : 'light' })
      await page.goto(url)
      await page.waitForSelector('html[data-ready]', { state: 'attached', timeout: 20000 })
      const height = await page.evaluate(() => document.documentElement.scrollHeight)
      await page.setViewportSize({ width: screen.viewport.width, height: Math.min(Math.max(height, 200), 8000) })
      const report = await page.evaluate(() => globalThis.talkboardCheck())
      const file = `${out}-${name}.png`
      await page.screenshot({ path: file })
      return [name, { file, ...report }]
    }))
    return Object.fromEntries(entries)
  } finally {
    await browser.close()
  }
}
