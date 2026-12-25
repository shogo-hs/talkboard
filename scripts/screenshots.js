// Draws docs/*.png for the READMEs from examples/. Run after `npm run build`: node scripts/screenshots.js
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { findBrowser, SCREENS } from '../src/look.js'
import { createTalkboard } from '../src/server.js'

const TALK = {
  ja: { ask: '何日も在庫を押さえるのは長い。1 時間でよいのでは？', answer: '1 時間にしました。1 時間で払えなかった人には、メールで知らせますか？', from: '「未払い」の注文は、いつまで残す？', to: '「未払い」の注文は 1 時間で取り消す', note: '未払いの注文は 1 時間で取り消す' },
  en: { ask: 'Holding the stock for days is too long. Is an hour enough?', answer: 'It is an hour now. Should we email people who run out of time?', from: 'How long do we keep an unpaid order?', to: 'Unpaid orders are cancelled after 1 hour', note: 'Unpaid orders are cancelled after 1 hour' },
}
const browser = await chromium.launch({ executablePath: findBrowser(), args: ['--force-device-scale-factor=2'] })
for (const [lang, talk] of Object.entries(TALK)) {
  const { server, store } = createTalkboard({ dir: mkdtempSync(join(tmpdir(), 'talkboard-shots-')) })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const url = `http://127.0.0.1:${server.address().port}/checkout`
  const source = readFileSync(new URL(`../examples/checkout.${lang}.html`, import.meta.url), 'utf8')
  const open = async (screen) => {
    const page = await browser.newPage({ ...screen, deviceScaleFactor: 2, locale: lang })
    await page.goto(url)
    const board = page.frameLocator('iframe')
    await board.locator('html[data-ready]').waitFor({ state: 'attached' })
    return { page, board, shot: async (name) => (await page.waitForTimeout(400), page.screenshot({ path: `docs/${name}.${lang}.png` })) }
  }
  store.show('checkout', { source, title: source.match(/<h1>(.*?)<\/h1>/)[1] })
  const waiting = () => fetch(`http://127.0.0.1:${server.address().port}/api/wait?seconds=60`).catch(() => {}) // so the page says an agent is there
  waiting()
  const phone = await open(SCREENS.phone)
  await phone.board.locator('#q-retry').click()
  await phone.page.locator('textarea').fill(talk.ask)
  await phone.shot('phone-comment')
  store.comment('checkout', [{ key: '#q-retry', label: talk.from, text: talk.ask, version: 1 }])
  store.markRead(store.unread([]))
  store.reply('checkout', 1, { text: talk.answer })
  store.show('checkout', { source: source.replace(talk.from, talk.to), note: talk.note })
  waiting()
  const pc = await open({ viewport: { width: 1500, height: 640 } })
  await pc.page.evaluate(() => localStorage.setItem('talkboard-seen-checkout', '1'))
  await pc.page.reload()
  await pc.board.locator('.tb-changed').waitFor()
  await pc.board.locator('.tb-pin').click()
  await pc.shot('pc-answer')
  server.close()
  server.closeAllConnections()
}
await browser.close()
