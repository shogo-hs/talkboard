import { spawn } from 'node:child_process'
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { MARK } from './export.js'
import { frameHtml, isSlides, readBoard, titleOf } from './frame.js'
import { picWords, searchPics } from '../board/pics.js'
import { searchIcons } from './icons.js'
import { look, takeStill } from './look.js'
import { PDF_MARK } from './pdf.js'
import { createTalkboard, elsewhere, loadKey, versionOnDisk } from './server.js'
import { home, toSlug } from './store.js'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const PORT = 4870
const HELP = `talkboard — draw a board, let a person point at it, read what they said

  talkboard show <file> [--board name] [--title text] [--note text]   check and publish a board (.html .svg .mmd, or - for stdin)
  talkboard wait [board…] [--timeout seconds]                         block until the person comments, then print the comments
  talkboard reply <board>/<thread> <text> [--done]                    answer in the thread
  talkboard comments [board…] [--all]                                 print open threads again
  talkboard look <file | board>                                       only check and take screenshots; of slides, one 1920×1080 PNG each
  talkboard source <board> [version]                                  print the source of a board
  talkboard export <board> [file]                                     one HTML file that opens without talkboard and without a network;
                                                                      a file name that ends in .pdf gives a PDF, with a page for each slide
  talkboard icons <word…>                                             names to use in icon="…"
  talkboard pics [word…]                                              words to use in pic="…": people, robots, faces, things
  talkboard list                                                      boards and their addresses
  talkboard rename <board> <name>                                     what the list calls it; it stays when you draw again
  talkboard delete <board…>                                           put boards in the trash; after 3 days there they are deleted for good
  talkboard trash                                                     what is in the trash, and until when
  talkboard restore <board>                                           take a board out of the trash, with its comments
  talkboard serve [--host 127.0.0.1] [--port ${PORT}] [--public-url https://…] [--no-key]
  talkboard url                                                       addresses to open, with the key
  talkboard guide [--skill]                                           how to draw a good board (read this first); --skill prints it as a SKILL.md

Environment: TALKBOARD_URL (a server elsewhere, may contain ?key=…), TALKBOARD_HOME (data), TALKBOARD_BROWSER (Chrome for checks), TALKBOARD_KEY`

const OPTIONS = {
  board: { type: 'string' }, title: { type: 'string' }, note: { type: 'string' }, timeout: { type: 'string' }, all: { type: 'boolean' }, done: { type: 'boolean' }, dark: { type: 'boolean' },
  force: { type: 'boolean' }, 'no-look': { type: 'boolean' }, host: { type: 'string' }, port: { type: 'string' }, 'public-url': { type: 'string' }, 'no-key': { type: 'boolean' }, skill: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' },
}

class Stop extends Error {}
const say = (...lines) => console.log(lines.join('\n'))
/** The error under `e` that says the system forbade something. Agents often run commands in a sandbox without the network, and "EPERM" alone does not tell them what to do. A name with several addresses fails with one error for each, under one that has no message. */
const forbidden = (e) => [e, ...(e.cause?.errors ?? [e.cause])].find((x) => ['EPERM', 'EACCES', 'EROFS'].includes(x?.code))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ---------------------------------------------------------------- talking to the server

function target() {
  const url = new URL(process.env.TALKBOARD_URL ?? `http://127.0.0.1:${PORT}`)
  const key = url.searchParams.get('key') ?? process.env.TALKBOARD_KEY
  return { base: url.origin + url.pathname.replace(/\/$/, ''), key, remote: Boolean(process.env.TALKBOARD_URL) }
}

async function call(path, { method = 'GET', body, signal } = {}) {
  const { base, key } = target()
  const headers = { ...(key && { authorization: `Bearer ${key}` }), ...(body && { 'content-type': 'application/json' }) }
  const res = await fetch(base + path, { method, headers, body: body && JSON.stringify(body), signal })
  if (res.headers.get('content-type') === 'application/pdf') return Buffer.from(await res.arrayBuffer())
  const text = await res.text()
  if (res.ok) return res.headers.get('content-type')?.startsWith('application/json') ? JSON.parse(text) : text
  let message = text.trim()
  try {
    message = JSON.parse(text).error
  } catch {}
  throw new Stop(message)
}

const alive = async () => {
  try {
    const health = await call('/api/health', { signal: AbortSignal.timeout(3000) })
    return health.talkboard ? health : null
  } catch (e) {
    if (e instanceof Stop || forbidden(e)) throw e
    return null
  }
}

const serverLog = () => join(home(), 'server.log')
/** Starts a server that outlives this process. The word `background` tells it that nobody chose how it runs, so that it may replace itself after an update. */
function startServer() {
  mkdirSync(home(), { recursive: true, mode: 0o700 })
  const out = openSync(serverLog(), 'a')
  const node = existsSync(process.execPath) ? process.execPath : 'node' // Node.js itself may have been updated as well
  spawn(node, [join(ROOT, 'bin', 'talkboard.js'), 'serve', 'background'], { detached: true, stdio: ['ignore', out, out] }).unref()
  closeSync(out)
}

/** Leaves the folder of the command that started this server: a folder that a process runs in cannot be removed on Windows, and its drive cannot be unmounted. */
function leaveFolder() {
  process.env.TALKBOARD_HOME = resolve(home()) // both may be relative to the folder that is left
  if (process.env.TALKBOARD_BROWSER) process.env.TALKBOARD_BROWSER = resolve(process.env.TALKBOARD_BROWSER)
  process.chdir(home())
}

/** What the server says about itself. Waits for one that is being replaced, and starts a local one when none is running. A server given by TALKBOARD_URL is never started. */
async function ready() {
  const { base, remote } = target()
  let started = remote
  for (const end = Date.now() + 5000; Date.now() < end; await sleep(100)) {
    const health = await alive()
    if (health && !health.renewing) return health
    if (!health && !started) startServer()
    started = true
  }
  throw new Stop(remote ? `No talkboard answers at ${base}` : `The server did not start; see ${serverLog()}`)
}

/** A server that somebody started with options of their own goes on as the version it was started from. Up to 0.15.0 it did not say which. */
function outdated({ version }) {
  const mine = versionOnDisk(), { base, remote } = target()
  if (version && version.localeCompare(mine, 'en', { numeric: true }) >= 0) return []
  const stop = 'on Linux and macOS: pkill -f "[t]alkboard.* serve"; on Windows: end the process that listens on its port'
  return [`note: the server at ${base} still runs ${version ? `talkboard ${version}` : 'an earlier talkboard'}, and this command is ${mine}. Until that server is restarted, parts of the update are missing. Tell the person: ${remote
    ? `with talkboard updated on the machine where it runs, stop the server there (${stop}) and start it again the way it was started`
    : `stop it (${stop}) and start it again with the options it had. If it had none, the next talkboard command starts it`}`]
}

/** For the commands about every board: those they had to leave out. */
const leftOut = ({ damaged = [] }) => damaged.map((d) => `note: ${d}. Tell the person`)

/** Where a board opens: with a server that listens on the network, on this machine and on another device. */
function addressOf(board, health) {
  if (!board.url.startsWith('/')) return board.url
  const { base } = target(), others = (health.elsewhere ?? []).filter((a) => a !== base)
  return base + board.url + (others.length ? `\n  on another device: ${others.map((a) => a + board.url).join(' or ')}` : '')
}

// ---------------------------------------------------------------- checking a board before anyone sees it

/** Serves one document on a private port, just for the browser that `use` opens there. */
async function serving(html, use) {
  const types = { '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' }
  const server = createServer((req, res) => {
    const asset = req.url.match(/^\/assets\/([\w.-]+)$/)?.[1]
    if (!asset) return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html)
    const path = ['dist/board', 'board'].map((d) => join(ROOT, d, asset)).find((p) => existsSync(p))
    res.writeHead(path ? 200 : 404, { 'content-type': types[extname(asset)] ?? 'text/plain' }).end(path && readFileSync(path))
  })
  await new Promise((ok, no) => server.once('error', no).listen(0, '127.0.0.1', ok))
  try {
    return await use(`http://127.0.0.1:${server.address().port}/`)
  } finally {
    server.close()
    server.closeAllConnections()
  }
}

const inspect = (source, name, dark) => serving(frameHtml(source), (url) => look(url, join(mkdtempSync(join(tmpdir(), 'talkboard-')), name), { dark, slides: isSlides(source) }))

const keysOf = (result) => new Set(Object.values(result).flatMap((r) => r.objects.map((o) => o.key)))

/** Prints what the check found. Returns the errors, which stop `show`, and the keys of all that can be pointed at (none when it was not checked). */
async function report(source, name, { dark, optional }) {
  let result
  try {
    result = await inspect(source, name, dark)
  } catch (e) {
    if (!optional || e.code !== 'NO_BROWSER') throw e.code === 'NO_BROWSER' ? new Stop(e.message) : e
    say(`not checked: ${e.message}`)
    return { errors: [] }
  }
  const problems = Object.entries(result).flatMap(([screen, r]) => r.problems.map((p) => ({ ...p, screen })))
  const lines = new Map()
  for (const p of problems) lines.set(p.message, { ...p, screens: [...(lines.get(p.message)?.screens ?? []), p.screen] })
  say(...Object.entries(result).flatMap(([screen, r]) => r.files.map((file) => `${screen.padEnd(5)} ${file}`)))
  if (!lines.size) say('No problems measured. Look at the pictures yourself before you rely on that.')
  for (const p of lines.values()) say(`${p.level === 'error' ? 'ERROR' : 'fix'} (${p.screens.join(', ')}) ${p.message}`)
  return { errors: problems.filter((p) => p.level === 'error'), keys: keysOf(result) }
}

/** Open threads whose mark was on the version before and is not on this one, each with what to do about it. Not said again once the agent has answered on this version, nor with the next one, which is compared with this one. */
async function lostMarks(board, keys) {
  const [before, now] = board.versions.slice(-2)
  const lost = board.threads.filter((t) => !t.done && t.key && !keys.has(t.key) && !t.messages.some((m) => m.by === 'agent' && m.at > now?.at))
  if (!lost.length || !now) return []
  let source, had
  try {
    source = await call(`/api/boards/${encodeURIComponent(board.slug)}/source/${before.n}`)
    had = keysOf(await inspect(source, board.slug))
  } catch {
    return [] // the new version is published by now: an old one that does not open must not fail the command
  }
  // An id can be given back when somebody wrote it: Mermaid makes up some of its own.
  const gone = (id) => /^[\p{L}\p{N}_-]+$/u.test(id) && had.has(`#${id}`) && !keys.has(`#${id}`) && new RegExp(`(?<![\\p{L}\\p{N}_])${id}(?![\\p{L}\\p{N}_])`, 'u').test(source)
  return lost.filter((t) => had.has(t.key)).map((t) => {
    const [, id, to, part] = t.key.match(/^#([^>/.]+)(?:>(.+?)(?:@\d+)?|([/.].+))?$/) ?? []
    const back = Object.entries({ [to ? 'the box it starts at' : part ? 'what it is a part of' : 'it']: id, 'the box it ends at': to }).filter(([, name]) => name && gone(name)).map(([what, name]) => `${what} id="${name}"`)
    return `note: the comment ${board.slug}/${t.id} on "${t.label}" has lost its mark in this version. ${back.length ? `If something here stands for that now, give ${back.join(' and ')} and show again${source.includes('mermaid') ? ' (in Mermaid, the id is the name the source uses; the words shown can stay as they are)' : ''}. If nothing does, say` : 'Say'} in the thread where to look instead, unless you did already`
  })
}

/** The words a person sees on a board, as a set. The segmenter also finds them where no spaces stand between them, as in Japanese. */
const wordsOf = (source) => new Set([...new Intl.Segmenter(undefined, { granularity: 'word' }).segment(source.replace(/<(style|script)\b[\s\S]*?<\/\1>|<[^>]+>/gi, ' ').toLowerCase())].filter((w) => w.isWordLike).map((w) => w.segment))

/**
 * What to do when this board was published over one of somebody else: every project on a machine shares one list, and agents like to call a board "architecture".
 * Measured: boards of two projects share up to two fifths of the words of the shorter one, and one board drawn again more than half. Boards about related things can share as much, and then nothing is said. Nor is it when this very drawing was here before: that is somebody putting a board back.
 * `was` is the board as it stood before, with the name that the list showed. That name alone could mislead: one given by a person stays when other work is drawn over it, so the drawing's own title comes first.
 */
async function drawnOver({ slug, versions }, source, was) {
  const earlier = versions.slice(0, -1).reverse(), now = wordsOf(source)
  const sourceOf = ({ n }) => call(`/api/boards/${encodeURIComponent(slug)}/source/${n}`).catch(() => '')
  if (!earlier.length) return []
  const [{ n }] = earlier, old = await sourceOf(earlier[0]), before = wordsOf(old), least = Math.min(before.size, now.size)
  if (least < 12 || now.intersection(before).size / least > 0.5) return [] // too few words to tell, or the same board
  for (const version of earlier.slice(1)) if (await sourceOf(version) === source.replace(/^\uFEFF/, '')) return [] // `call` reads without that mark, a file may have it
  const own = titleOf(old) || slug, listed = was?.versions.at(-1).n === n ? was.title : own // the same file shown once more: by now the list names that one
  return [`note: this may have replaced another board. Until now "${slug}" showed "${own}" (v${n}${listed === own ? '' : `, "${listed}" in the list`}), which has few words in common with yours. If yours is that board drawn anew, go on. If not, it belongs to other work, and so do its comments: answer none of them. Before you give out the address or wait, publish yours under a name of its own, such as --board <project>-${slug}, and put the other one back: talkboard source ${slug} ${n} > ${slug}-v${n}.html, then talkboard show ${slug}-v${n}.html --board ${slug}`]
}

function load(file) {
  if (!file) throw new Stop('Which file? talkboard show <file>')
  let text
  try {
    text = readFileSync(file === '-' ? 0 : file, 'utf8')
  } catch (e) {
    throw new Stop(`Cannot read ${file}: ${e.message}`)
  }
  // The first two bytes of UTF-16 are never UTF-8. Read on, it would be published as a board of broken letters.
  if (/^\uFFFD\uFFFD/.test(text)) throw new Stop(`${file === '-' ? 'The input' : file} is not UTF-8. If > in Windows PowerShell wrote it, other letters than English ones may be lost in it too: run that command again in Command Prompt, or as cmd /c "… > file". Otherwise save the file as UTF-8`)
  return readBoard(text, basename(file), file === '-' ? '.' : dirname(resolve(file)))
}

// ---------------------------------------------------------------- threads as text

const threadText = (t) => {
  const at = t.key ? `"${t.label}" [${t.key}]` : 'the whole board'
  const old = t.version < t.latest ? ` (they were looking at v${t.version}; v${t.latest} is the latest)` : ''
  return [`${t.board}/${t.id} on ${at}${old}${t.done ? ' — done' : ''}`, ...t.messages.map((m) => `  ${m.by}: ${m.text.replace(/\n/g, '\n    ')}`)].join('\n')
}
const when = (at) => new Date(at).toLocaleString('en', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
const NEXT = 'Next: redraw with `talkboard show` if the board should change, answer each thread with `talkboard reply <board>/<thread> "…"` (add --done only when nothing is left to say; otherwise the person closes it), then run `talkboard wait` again.'

// ---------------------------------------------------------------- commands

const commands = {
  async show([file], o) {
    const source = load(file)
    const slug = toSlug(o.board ?? (file === '-' ? '' : basename(file, extname(file))))
    if (!slug) throw new Stop('Give the board a name: --board <name>')
    let keys
    if (!o['no-look']) {
      const found = await report(source, slug, { dark: o.dark, optional: true }), { errors } = found
      keys = found.keys
      if (errors.length && !o.force) throw new Stop('Not published because of the errors above (--force publishes anyway)')
    }
    const health = await ready()
    const was = await call(`/api/boards/${encodeURIComponent(slug)}`).catch(() => undefined) // a new board; any other trouble stops the next line as well
    const board = await call(`/api/boards/${encodeURIComponent(slug)}`, { method: 'PUT', body: { source, title: o.title ?? titleOf(source), note: o.note ?? '' } })
    const address = addressOf(board, health)
    say(`published ${slug} v${board.versions.at(-1).n}: ${address}`, `Tell the person ${address.includes('\n') ? 'both kinds of address, as the first opens only on this machine' : 'the address'}, then run: talkboard wait ${slug}`, ...outdated(health))
    for (const line of [...await drawnOver(board, source, was), ...keys ? await lostMarks(board, keys) : []]) say(line)
  },

  async wait(boards, o) {
    const health = await ready()
    if (!boards.length) for (const line of leftOut(health)) say(line)
    const end = o.timeout ? Date.now() + Number(o.timeout) * 1000 : Infinity
    if (Number.isNaN(end)) throw new Stop('--timeout takes seconds')
    let failures = 0
    while (Date.now() < end) {
      const seconds = Math.min(50, Math.max(1, Math.ceil((end - Date.now()) / 1000)))
      try {
        const { threads } = await call(`/api/wait?${new URLSearchParams([...boards.map((b) => ['board', b]), ['seconds', seconds]])}`)
        failures = 0
        if (threads.length) return say(...threads.map(threadText), '', NEXT)
      } catch (e) {
        if (e instanceof Stop || ++failures > 60) throw e // a restart of the server should not end the wait
        await sleep(2000)
      }
    }
    say('No comments yet.')
    return 2
  },

  async reply([id, ...words], o) {
    const [, slug, n] = id?.match(/^(.+)\/(\d+)$/) ?? []
    if (!slug) throw new Stop('Which thread? talkboard reply <board>/<thread> "text"')
    await ready()
    await call(`/api/boards/${encodeURIComponent(slug)}/replies/${n}`, { method: 'POST', body: { text: words.join(' '), done: o.done } })
    say(`replied to ${id}${o.done ? ' and marked it done' : ''}`)
  },

  async comments(boards, o) {
    const health = await ready()
    const { threads } = await call(`/api/comments?${new URLSearchParams([...boards.map((b) => ['board', b]), ...(o.all ? [['all', '1']] : [])])}`)
    say(threads.length ? threads.map(threadText).join('\n') : 'No open threads.', ...(boards.length ? [] : leftOut(health)))
  },

  async look([what], o) {
    const isFile = what === '-' || /\.(html?|svg|mmd|mermaid)$/.test(what ?? '')
    if (!isFile) await ready()
    const source = isFile ? load(what) : await call(`/api/boards/${encodeURIComponent(what ?? '')}/source`)
    return (await report(source, toSlug(basename(what, extname(what))) || 'board', { dark: o.dark })).errors.length ? 1 : 0
  },

  async source([slug, version]) {
    if (!slug) throw new Stop('Which board? talkboard source <board>')
    await ready()
    process.stdout.write(await call(`/api/boards/${encodeURIComponent(slug)}/source${version ? `/${version}` : ''}`))
  },

  async export([slug, file = `${slug}-export.html`], o) {
    if (!slug) throw new Stop('Which board? talkboard export <board> [file]')
    const health = await ready()
    const path = resolve(file)
    const unless = (act) => {
      try {
        return act()
      } catch (e) {
        throw forbidden(e) ? e : new Stop(`Cannot write ${path}: ${e.message}`)
      }
    }
    if (!o.force && existsSync(path) && ![unless(() => readFileSync(path, 'latin1'))].some((text) => text.startsWith(MARK) || text.endsWith(PDF_MARK))) throw new Stop(`${path} exists and is not an exported board. Name another file, or add --force to write over it`)
    const { versions } = await call(`/api/boards/${encodeURIComponent(slug)}`), { n } = versions.at(-1)
    const orOutdated = (e) => {
      throw e instanceof Stop ? new Stop([e.message, ...outdated(health)].join('\n')) : e
    }
    if (/\.pdf$/i.test(path)) {
      const pdf = await call(`/api/boards/${encodeURIComponent(slug)}/pdf/${n}`).catch(orOutdated)
      unless(() => writeFileSync(path, pdf))
      return say(`exported ${slug} v${n}: ${path} (${(pdf.length / 1e6).toFixed(1)} MB)`, 'Slides have a page each, and what stands outside them is not in the file; any other board is one page. Comments and replies are not in it. Tell the person, and let them decide whom it goes to.')
    }
    let still, why
    try {
      const html = await call(`/frame/${encodeURIComponent(slug)}/${n}?still`) // from the server, which may have icons that this machine has not
      still = await serving(html, (url) => takeStill(url, isSlides(html)))
    } catch (e) {
      why = e.message.split('\n')[0].replace('run talkboard look outside it to have the board checked', 'run talkboard export outside it')
    }
    const { html, kept } = await call(`/api/boards/${encodeURIComponent(slug)}/export/${n}`, { method: 'POST', body: { still } }).catch(orOutdated)
    unless(() => writeFileSync(path, html))
    say(`exported ${slug} v${n}: ${path} (${(Buffer.byteLength(html) / 1e6).toFixed(1)} MB)`,
      'Whoever gets this file can read everything on the board, and what is only in its source, such as hidden words and notes in CSS or Mermaid. Comments, replies and older versions are not in it. Tell the person, and let them decide whom it goes to.',
      ...(why ? [`note: the file shows nothing where scripts do not run, as in the preview of some mail and chat apps, because the picture for that could not be made: ${why}. In a browser it opens as usual. The Export button on the page of the board makes a file with that picture`] : []),
      ...(kept ? [`note: ${kept} picture${kept > 1 ? 's are' : ' is'} of a kind that talkboard cannot clean. What a camera or an editor wrote there, such as the place of a photo, is still in the file. To have it taken out, use JPEG, PNG, WebP or GIF on the board, and SVG in base64`] : []))
  },

  async list() {
    const health = await ready()
    const boards = await call('/api/boards')
    say(boards.length ? boards.map((b) => `${b.slug}  v${b.versions.length}  ${b.open} open  ${b.favorite ? '★ ' : ''}${b.title}\n  ${addressOf(b, health)}`).join('\n') : 'No boards yet.', ...leftOut(health))
  },

  async rename([slug, ...words]) {
    if (!slug || !words.length) throw new Stop('Which board, and what name? talkboard rename <board> "new name"')
    await ready()
    const board = await call(`/api/boards/${encodeURIComponent(slug)}/title`, { method: 'PUT', body: { title: words.join(' ') } })
    say(`${slug} is now called "${board.title}". Its address and its name in commands stay the same`)
  },

  async delete(boards) {
    if (!boards.length) throw new Stop('Which board? talkboard delete <board>')
    await ready()
    for (const slug of boards) {
      const { until } = await call(`/api/boards/${encodeURIComponent(slug)}`, { method: 'DELETE' })
      say(`${slug} is in the trash until ${when(until)}, then it is deleted for good. To bring it back: talkboard restore ${slug}`)
    }
  },

  async trash() {
    await ready()
    const boards = await call('/api/trash')
    say(boards.length ? boards.map((b) => `${b.slug}  until ${when(b.until)}  ${b.title}\n  ${b.id}`).join('\n') : 'The trash is empty.')
  },

  async restore([name]) {
    if (!name) throw new Stop('Which board? talkboard restore <board>, with a name from talkboard trash')
    const health = await ready()
    const board = await call(`/api/trash/${encodeURIComponent(name)}/restore`, { method: 'POST' })
    say(`restored as ${board.slug}: ${addressOf(board, health)}`)
  },

  async serve([how], o) {
    const host = o.host ?? '127.0.0.1', port = Number(o.port ?? PORT), publicUrl = o['public-url']
    if (publicUrl && !URL.canParse(publicUrl)) throw new Stop('--public-url takes a full address such as https://talkboard.example.com')
    if (o['no-key'] && !publicUrl) throw new Stop('--no-key only applies to --public-url')
    if (how === 'background') leaveFolder()
    const renew = () => {
      if (!server.listening) return // two commands may ask at once
      server.close(() => (startServer(), process.exit(0)))
      setTimeout(() => server.closeAllConnections(), 300) // open pages and waiting agents never hang up by themselves; they connect again
    }
    const { server } = createTalkboard({ dir: home(), publicUrl, open: o['no-key'], renew: how === 'background' ? renew : undefined })
    await new Promise((ok, no) => server.once('error', no).listen(port, host, ok)).catch((e) => {
      if (e.code === 'EPERM') throw e
      throw new Stop(e.code === 'EADDRINUSE' ? `Port ${port} is taken; is talkboard already running? Try --port` : e.message)
    })
    const others = elsewhere(server), here = others.length && !/^(0\.0\.0\.0|::)$/.test(host) ? [] : [`http://127.0.0.1:${server.address().port}/`]
    const hidden = !process.env.TALKBOARD_URL && (!here.length || port !== PORT)
    say(`talkboard on ${[...here, ...withKey(others, publicUrl, loadKey(home()), o['no-key'])].join('\n       ')}`, ...(hidden ? ['Other commands do not look there by themselves: set TALKBOARD_URL to the first address above'] : []))
    const stop = () => (server.close(), server.closeAllConnections(), process.exit(0))
    process.once('SIGINT', stop).once('SIGTERM', stop)
    return new Promise(() => {})
  },

  async url() {
    const { elsewhere = [], publicUrl } = await ready(), { base, key = loadKey(home()) } = target()
    say(`${base}/`, ...withKey(elsewhere, publicUrl, key))
  },

  icons(words) {
    if (!words.length) throw new Stop('Which icon? talkboard icons truck hospital')
    for (const word of words) {
      const names = searchIcons(word.toLowerCase()), kinds = Map.groupBy(names, (n) => n.match(/^\w+:/)?.[0] ?? 'line')
      say(`${word}: ${names.length ? [...kinds.values()].map((k) => k.slice(0, 12).join(' ') + (k.length > 12 ? ` (+${k.length - 12})` : '')).join('\n  ') : 'nothing. The names are English; try a simpler word'}`)
    }
  },

  pics(words) {
    if (!words.length) return say(...Object.entries(picWords()).map(([kind, names]) => `${kind}: ${names.join(' ')}`))
    for (const word of words) say(`${word}: ${searchPics(word.toLowerCase()).slice(0, 12).join(' ') || 'nothing. The words are English; try a simpler one, or talkboard pics for all'}`)
  },

  guide: (_, o) => {
    const text = readFileSync(join(ROOT, 'skills/talkboard/SKILL.md'), 'utf8')
    process.stdout.write(o.skill ? text : text.replace(/^---[\s\S]*?---\s*/, ''))
  },
}

/** The addresses for other devices, which have to show the key once. */
function withKey(others, publicUrl, key, open) {
  const out = others.map((a) => `${a}/?key=${key}`)
  if (publicUrl) out.push(`${publicUrl.replace(/\/$/, '')}/${open ? '' : `?key=${key}`}`)
  return out
}

export async function main(argv) {
  try {
    const { values, positionals } = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true })
    const [name, ...rest] = positionals
    if (values.version) return say(versionOnDisk())
    if (values.help || !name) return say(HELP)
    if (!Object.hasOwn(commands, name)) throw new Stop(`There is no command "${name}". Run talkboard --help`)
    return (await commands[name](rest, values)) ?? 0
  } catch (e) {
    const no = forbidden(e)
    if (no?.code === 'EACCES' && no.path) console.error(`talkboard: this command was not allowed to use a file or folder: ${no.message}
Look at who owns that path and who may read and write there. If this user may, a sandbox forbids it: run the same command again outside the sandbox.`)
    else if (no) console.error(`talkboard: this command was not allowed to do something talkboard needs, probably by a sandbox around it: ${no.message.split(' - Local')[0]}
Run the same command again outside the sandbox. If that takes the person's permission, ask them for it.`)
    else console.error(e instanceof Stop || e.code?.startsWith?.('ERR_PARSE_ARGS') ? `talkboard: ${e.message}` : e)
    return 1
  }
}
