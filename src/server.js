import { randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { networkInterfaces } from 'node:os'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createGzip, gzipSync } from 'node:zlib'
import { exportHtml } from './export.js'
import { frameHtml, policy } from './frame.js'
import { boardPdf } from './pdf.js'
import { Refused, Store } from './store.js'
import { withoutTraces } from './traces.js'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
/** The version on disk. After an update it is no longer the one that a running server was started from. */
export const versionOnDisk = () => JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version
const VERSION = versionOnDisk()
const updated = () => {
  try {
    return versionOnDisk() !== VERSION
  } catch {
    return false // in the middle of an update, or uninstalled
  }
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' }
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/
const isLocalAddress = (a) => /^(::1|(::ffff:)?127\.)/.test(a ?? '')

/** Networks inside this machine, of containers and virtual machines. Another bridge, such as br-lan, may be the way out. */
const INSIDE = /^(docker|podman|cni|veth|virbr|vboxnet|vmnet|(lxc|lxd|incus)br|br-[0-9a-f]{12}$|vEthernet \((WSL|Default Switch)|VMware Network Adapter|VirtualBox Host-Only)/

/** Where other devices reach a listening server. */
export function elsewhere(server) {
  const { address, port } = server.address()
  if (isLocalAddress(address)) return []
  const hosts = /^(0\.0\.0\.0|::)$/.test(address)
    ? Object.entries(networkInterfaces()).flatMap(([name, list]) => INSIDE.test(name) ? [] : list.filter((a) => a.family === 'IPv4' && !a.internal).map((a) => a.address))
    : [address.includes(':') ? `[${address}]` : address]
  return hosts.map((host) => `http://${host}:${port}`)
}

export function loadKey(dir) {
  if (process.env.TALKBOARD_KEY) return process.env.TALKBOARD_KEY
  const file = join(dir, 'key')
  if (!existsSync(file)) {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    writeFileSync(file, randomBytes(18).toString('base64url'), { mode: 0o600 })
  }
  return readFileSync(file, 'utf8').trim()
}

const same = (a, b) => {
  const [x, y] = [Buffer.from(String(a)), Buffer.from(String(b))]
  return x.length === y.length && timingSafeEqual(x, y)
}

const TEXT = /^text\/|json|svg/
const takesGzip = (req) => /\bgzip\b(?!\s*;\s*q=0(\.0*)?\s*(,|$))/i.test(req.headers['accept-encoding'] ?? '')

/**
 * Sends a whole answer, text compressed: on a phone's connection, the size is most of the wait.
 * `zipped` gives a compressed form that is kept. The rest is compressed off the main thread, so a board of megabytes holds up nobody else.
 */
function send(res, status, headers, body, zipped) {
  if (TEXT.test(headers['content-type'])) {
    headers = { ...headers, vary: 'accept-encoding' }
    if (Buffer.byteLength(body) > 1000 && takesGzip(res.req)) {
      headers['content-encoding'] = 'gzip'
      if (zipped) body = zipped(body)
      else {
        const zip = createGzip()
        zip.pipe(res.writeHead(status, headers))
        return zip.end(body)
      }
    }
  }
  res.writeHead(status, headers)
  res.end(body)
}

const kept = new Map()
/** The compressed form of a file of the package, made once. An update can keep the date of a file, but not its ctime. */
function zippedFile(path, body) {
  const { ctimeMs } = statSync(path)
  if (kept.get(path)?.ctimeMs !== ctimeMs) kept.set(path, { ctimeMs, zipped: gzipSync(body) })
  return kept.get(path).zipped
}

async function body(req, most = 20_000_000) {
  // A JSON content type cannot be sent across sites without a preflight, which this server never grants.
  if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new Refused(415, 'Send application/json')
  const parts = []
  let size = 0
  for await (const part of req) {
    if ((size += part.length) > most) throw new Refused(413, `The request is larger than ${most / 1e6} MB`)
    parts.push(part)
  }
  try {
    const value = JSON.parse(Buffer.concat(parts).toString('utf8'))
    if (value && typeof value === 'object') return value
  } catch {}
  throw new Refused(400, 'The request body is not a JSON object')
}

/**
 * @param {{ dir: string, publicUrl?: string, open?: boolean, renew?: () => void }} options `open` drops the key for publicUrl, when a proxy already decides who gets in.
 * `renew` replaces this server; it is called when a command asks how the server is and the package was updated since it started.
 */
export function createTalkboard({ dir, publicUrl, open = false, renew }) {
  const store = new Store(dir), key = loadKey(dir)
  const publicHost = publicUrl && new URL(publicUrl).host
  const watchers = new Set(), streams = new Set()

  const watched = (slug) => [...watchers].some((w) => !w.slugs.length || w.slugs.includes(slug))
  const emit = (slug) => {
    const line = `data: ${JSON.stringify({ board: slug })}\n\n`
    for (const res of streams) res.write(line)
    for (const w of [...watchers]) w.check()
  }

  // Deleted boards leave the trash for good after three days, also when nobody looks at it.
  const sweep = () => {
    try {
      store.trash()
    } catch (e) {
      console.error(e)
    }
  }
  sweep()
  setInterval(sweep, 3600_000).unref()

  const allowed = (req, url) => {
    const host = req.headers.host ?? '', name = host.replace(/:\d+$/, '')
    // Behind a proxy every request comes from this machine, and the caller can write any Host.
    const direct = !['x-forwarded-for', 'x-forwarded-host', 'forwarded', 'via'].some((h) => h in req.headers)
    if (isLocalAddress(req.socket.remoteAddress) && ((direct && LOCAL.test(name)) || (open && host === publicHost))) return true
    const cookie = req.headers.cookie?.match(/(?:^|;\s*)talkboard=([^;]+)/)?.[1]
    const given = req.headers.authorization?.replace(/^Bearer /, '') ?? url.searchParams.get('key') ?? cookie
    return given != null && same(given, key)
  }

  const json = (res, value, status = 200) => {
    send(res, status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }, JSON.stringify(value))
  }
  const file = (res, path, headers = {}) => {
    if (!existsSync(path)) throw new Refused(404, 'Not found')
    send(res, 200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream', 'x-content-type-options': 'nosniff', ...headers }, readFileSync(path), (body) => zippedFile(path, body))
  }
  const view = (b) => ({ ...b, watched: watched(b.slug), url: `${publicUrl?.replace(/\/$/, '') ?? ''}/${encodeURIComponent(b.slug)}` })

  function wait(req, res, url) {
    const slugs = url.searchParams.getAll('board')
    const seconds = Math.min(Math.max(Number(url.searchParams.get('seconds')) || 50, 1), 300)
    slugs.forEach((s) => store.get(s)) // an unknown board is an error now, not an endless wait
    const covered = () => (slugs.length ? slugs : [undefined]).every(watched) // without a name, only by somebody who waits for every board
    const finish = (threads) => {
      clearTimeout(timer)
      watchers.delete(me)
      if (res.destroyed) return
      json(res, { threads })
      if (threads.length) {
        store.markRead(threads)
        for (const s of new Set(threads.map((t) => t.board))) emit(s)
        return
      }
      // Nothing yet: an agent that waits in the foreground asks again after a few seconds of its own, so the boards stay watched that long. If it does not, open pages have to hear that it left.
      const between = { slugs, between: true, check: () => {} }
      watchers.add(between)
      setTimeout(() => {
        watchers.delete(between)
        if (!covered()) announce()
      }, 20_000).unref()
    }
    const me = { slugs, check: () => {
      const gone = slugs.find((s) => !store.has(s))
      if (gone) {
        clearTimeout(timer)
        watchers.delete(me)
        return json(res, { error: `Board "${gone}" was deleted, so nobody will comment on it. Stop waiting for it` }, 410)
      }
      let threads
      try {
        threads = store.unread(slugs)
      } catch (e) { // a record was damaged meanwhile: that ends this wait, and nobody else's
        clearTimeout(timer)
        watchers.delete(me)
        return fail(res, e)
      }
      if (threads.length) finish(threads)
    } }
    const timer = setTimeout(() => finish([]), seconds * 1000)
    res.on('close', () => {
      clearTimeout(timer)
      if (watchers.delete(me)) announce()
    })
    const before = covered()
    for (const w of watchers) if (w.between && String(w.slugs) === String(slugs)) watchers.delete(w) // asked again: from here on only this wait counts
    watchers.add(me)
    if (!before) announce()
    me.check()
  }
  const announce = () => streams.forEach((res) => res.write('data: {}\n\n'))

  async function handle(req, res) {
    const url = new URL(req.url, 'http://talkboard')
    const path = decodeURIComponent(url.pathname), method = req.method
    const asset = path.match(/^\/assets\/([\w.-]+)$/)?.[1]
    if (asset && method === 'GET') {
      // The kit is public code. The frame has an opaque origin, so module scripts need CORS.
      const built = join(ROOT, 'dist', 'board', asset)
      return file(res, existsSync(built) ? built : join(ROOT, 'board', asset), { 'access-control-allow-origin': '*', 'cache-control': /^fonts\.css$|\.woff2$/.test(asset) ? 'max-age=86400' : 'no-cache' })
    }
    if (!allowed(req, url)) {
      res.writeHead(401, { 'content-type': 'text/plain; charset=utf-8' })
      return res.end('This talkboard needs its key. Open the address that `talkboard serve` or `talkboard url` prints.\n')
    }
    if (url.searchParams.has('key') && method === 'GET' && !path.startsWith('/api/')) {
      url.searchParams.delete('key')
      const secure = req.headers['x-forwarded-proto'] === 'https' || publicUrl?.startsWith('https:') && req.headers.host === publicHost
      res.writeHead(303, { location: encodeURI(path) + url.search, 'set-cookie': `talkboard=${key}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${secure ? '; Secure' : ''}`, 'referrer-policy': 'no-referrer' })
      return res.end()
    }
    // Reading has effects too: waiting for comments marks them as read. Commands send no such header, a typed address sends `none`.
    if (path.startsWith('/api/') && !['same-origin', 'none', undefined].includes(req.headers['sec-fetch-site'])) throw new Refused(403, 'Requests from other sites are refused')
    if (method !== 'GET') {
      const origin = req.headers.origin
      if (origin && (!URL.canParse(origin) || new URL(origin).host !== req.headers.host)) throw new Refused(403, 'Requests from other sites are refused')
    }

    const picture = (html) => {
      send(res, 200, { 'content-type': TYPES['.html'], 'content-security-policy': `${policy(`${req.headers.host}/assets/`)}; sandbox allow-scripts allow-popups`, 'referrer-policy': 'no-referrer', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }, html)
    }
    const frame = path.match(/^\/frame\/([^/]+)\/(\d+)$/)
    if (frame && method === 'GET') {
      const n = Number(frame[2])
      const since = Number(url.searchParams.get('since')) || n - 1
      const prev = since > 0 && since < n ? store.source(frame[1], since) : null
      // For the picture in an exported file: Mermaid fixes its colours while it draws, and a scroll bar would move the arrows.
      if (url.searchParams.has('still')) return picture(frameHtml(withoutTraces(store.source(frame[1], n)).source).replace('</head>', '<style>:root { color-scheme: light; overflow: hidden; }</style></head>'))
      return picture(frameHtml(store.source(frame[1], n), prev, undefined, url.searchParams.has('small')))
    }
    const old = path.match(/^\/frame\/trash\/([^/]+)$/)?.[1]
    if (old && method === 'GET') return picture(frameHtml(store.trashedSource(old), null, undefined, true))

    if (path === '/api/health' && method === 'GET') {
      const renewing = Boolean(renew) && updated()
      if (renewing) res.once('finish', renew)
      return json(res, { talkboard: 1, version: VERSION, renewing, publicUrl: publicUrl ?? null, elsewhere: server.listening ? elsewhere(server) : [], damaged: store.damaged() })
    }
    if (path === '/api/wait' && method === 'GET') return wait(req, res, url)
    if (path === '/api/comments' && method === 'GET') return json(res, { threads: store.look(url.searchParams.getAll('board'), url.searchParams.has('all')) })
    if (path === '/api/events' && method === 'GET') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' })
      res.write('retry: 2000\n\n')
      streams.add(res)
      const beat = setInterval(() => res.write(': beat\n\n'), 25000)
      res.on('close', () => (clearInterval(beat), streams.delete(res)))
      return
    }
    if (path === '/api/boards' && method === 'GET') return json(res, store.list().map((b) => ({ ...view(b), threads: undefined, open: b.threads.filter((t) => !t.done).length, replies: b.threads.filter((t) => t.messages.at(-1).by === 'agent').map((t) => ({ id: t.id, count: t.messages.length, at: t.messages.at(-1).at, done: t.done })) })))

    if (path === '/api/trash' && method === 'GET') return json(res, store.trash().map(({ threads, ...b }) => b))
    const back = path.match(/^\/api\/trash\/([^/]+)\/restore$/)?.[1]
    if (back && method === 'POST') {
      const board = store.restore(back)
      json(res, view(board))
      return emit(board.slug)
    }

    const [, slug, rest = '', id] = path.match(/^\/api\/boards\/([^/]+)(?:\/(source|comments|replies|done|title|favorite|export|pdf)(?:\/(\d+))?)?$/) ?? []
    if (slug) {
      if (method === 'GET' && !rest) return json(res, view(store.get(slug)))
      if (method === 'DELETE' && !rest) {
        json(res, store.remove(slug))
        return emit(slug)
      }
      if (method === 'GET' && rest === 'source') {
        const source = store.source(slug, id ? Number(id) : store.get(slug).versions.at(-1).n)
        return send(res, 200, { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff' }, source)
      }
      if (method === 'GET' && rest === 'pdf' && id) {
        const pdf = await boardPdf(store.source(slug, Number(id)), store.get(slug).title)
        return send(res, 200, { 'content-type': 'application/pdf', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }, pdf)
      }
      if (method === 'POST' && rest === 'export') {
        const { still } = await body(req, 100_000_000) // the drawing, with every picture of the board in it
        return json(res, exportHtml(store.source(slug, Number(id)), store.get(slug).title, typeof still === 'string' ? still : ''))
      }
      const act = {
        'PUT ': (b) => store.show(slug, b),
        'PUT title': (b) => store.rename(slug, b.title),
        'PUT favorite': (b) => store.favorite(slug, b.favorite),
        'POST comments': (b) => store.comment(slug, b.comments),
        'POST replies': (b) => store.reply(slug, id, b),
        'POST done': (b) => store.settle(slug, id, b.done ?? true),
      }[`${method} ${rest}`]
      if (act) {
        const board = act(await body(req))
        json(res, view(board))
        return emit(slug)
      }
    }
    if (method !== 'GET' || path.startsWith('/api/')) throw new Refused(404, 'Not found')

    const app = path.match(/^\/app\/([\w./-]+)$/)?.[1]
    if (app && !app.includes('..')) return file(res, join(ROOT, 'dist', 'app', app), { 'cache-control': 'max-age=31536000, immutable' })
    if (path === '/icon.svg') return file(res, join(ROOT, 'dist', 'icon.svg'))
    return file(res, join(ROOT, 'dist', 'index.html'), { 'cache-control': 'no-cache', 'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'", 'referrer-policy': 'no-referrer' })
  }

  function fail(res, e) {
    if (res.headersSent) return res.destroy()
    const status = e.status ?? (e instanceof URIError ? 400 : 500)
    if (status === 500) console.error(e)
    json(res, { error: status === 500 && !(e instanceof Refused) ? 'The server failed; see its log' : e.message }, status)
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((e) => fail(res, e))
  })
  return { server, store, key }
}
