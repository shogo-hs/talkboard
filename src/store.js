// Boards on disk: <home>/boards/<slug>/{board.json,v1.html,v2.html,…}. One server process owns the folder.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { isSlides } from './frame.js'

export const home = () => process.env.TALKBOARD_HOME ?? join(process.env.XDG_DATA_HOME ?? join(homedir(), '.local', 'share'), 'talkboard')

export class Refused extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

const KEPT = 3 * 24 * 3600 * 1000 // how long a deleted board can be restored
const SLUG = /^[\p{L}\p{N}][\p{L}\p{M}\p{N}_-]{0,79}$/u
export const toSlug = (name) => name.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}_-]+/gu, '-').replace(/^[-_]+|-+$/g, '').slice(0, 80)
const text = (value, name, max) => {
  if (typeof value !== 'string' || !value.trim()) throw new Refused(400, `${name} is empty`)
  if (value.length > max) throw new Refused(413, `${name} is longer than ${max} characters`)
  return value
}

/** Whether a record has all the parts that the rest of the code takes for granted. */
const isWhole = (b) => [b?.slug, b?.title, b?.updated].every((x) => typeof x === 'string')
  && Array.isArray(b.versions) && b.versions.length > 0 && b.versions.every((v) => Number.isInteger(v?.n))
  && Array.isArray(b.threads) && b.threads.every((t) => Array.isArray(t?.messages) && t.messages.length > 0 && t.messages.every((m) => typeof m?.text === 'string'))

export class Store {
  constructor(dir) {
    this.dir = join(dir, 'boards')
    this.bin = join(dir, 'deleted')
    mkdirSync(this.dir, { recursive: true, mode: 0o700 })
  }

  #path(slug, file = '') {
    if (!SLUG.test(slug ?? '')) throw new Refused(400, `"${slug}" cannot be a board name: use letters, digits, - and _`)
    return join(this.dir, slug, file)
  }

  #write(path, data) {
    writeFileSync(`${path}.tmp`, data)
    renameSync(`${path}.tmp`, path)
  }

  #save(board) {
    this.#write(this.#path(board.slug, 'board.json'), JSON.stringify(board, null, 1))
    return board
  }

  has(slug) {
    return existsSync(this.#path(slug, 'board.json'))
  }

  get(slug) {
    if (!this.has(slug)) throw new Refused(404, `There is no board named "${slug}"`)
    const folder = resolve(this.#path(slug)), file = join(folder, 'board.json')
    let board
    try {
      board = JSON.parse(readFileSync(file, 'utf8'))
    } catch (e) {
      // The system refused, which says nothing about what is in the file.
      if (e.code) throw new Refused(500, `The record of the board "${slug}" cannot be read (${e.code}): on the machine where the server runs, it could not open ${file}. What is in the file may be whole, so do not replace it: first let the server open it, for example by giving its user the permission`)
    }
    if (!isWhole(board)) throw new Refused(500, `The record of the board "${slug}" cannot be read: on the machine where the server runs, ${file} is empty, cut off or lacks a part. It was left as it is. With a copy of that file from a backup, the board comes back with its comments. Without one, move the folder ${folder} somewhere else, out of boards: that frees the name, and the drawings stay in the folder as v1.html and so on`)
    return board
  }

  source(slug, n) {
    if (!this.get(slug).versions.some((v) => v.n === n)) throw new Refused(404, `Board "${slug}" has no version ${n}`)
    return readFileSync(this.#path(slug, `v${n}.html`), 'utf8')
  }

  /** Every board, or the error in its place: one damaged record must not take the others with it. */
  #all() {
    return readdirSync(this.dir).filter((d) => SLUG.test(d) && this.has(d)).map((d) => {
      try {
        return this.get(d)
      } catch (e) {
        return e
      }
    })
  }

  list() {
    return this.#all().filter((b) => !(b instanceof Error)).sort((a, b) => b.updated.localeCompare(a.updated))
  }

  /** What to tell about the boards that `list` leaves out. */
  damaged() {
    return this.#all().filter((b) => b instanceof Error).map((e) => e.message)
  }

  /** A new version, or the same one when nothing changed. */
  show(slug, { source, title, note = '' }) {
    text(source, 'The board', 8_000_000)
    const now = new Date().toISOString()
    mkdirSync(this.#path(slug), { recursive: true })
    const board = this.has(slug) ? this.get(slug) : { slug, title: slug, created: now, versions: [], threads: [] }
    const last = board.versions.at(-1)
    if (title && !board.named) board.title = String(title).slice(0, 200)
    if (!last || this.source(slug, last.n) !== source) {
      const n = (last?.n ?? 0) + 1
      this.#write(this.#path(slug, `v${n}.html`), source)
      board.versions.push({ n, at: now, note: String(note).slice(0, 500), ...(isSlides(source) && { slides: true }) })
      board.updated = now
    }
    return this.#save(board)
  }

  /** A name somebody chose stays when the board is drawn again. The slug, and with it the address, never changes. */
  rename(slug, title) {
    const board = this.get(slug)
    board.title = text(title, 'The name', 200).trim()
    board.named = true
    return this.#save(board)
  }

  /** A favorite cannot be deleted. */
  favorite(slug, on) {
    if (typeof on !== 'boolean') throw new Refused(400, 'favorite is true or false')
    return this.#save({ ...this.get(slug), favorite: on })
  }

  /** Into the trash, where it can be restored until it is three days old. */
  remove(slug) {
    const board = this.get(slug)
    if (board.favorite) throw new Refused(409, `"${slug}" is a favorite, so it cannot be deleted. Only the person takes it off the favorites, with the star in the list`)
    this.#save({ ...board, deleted: new Date().toISOString() })
    mkdirSync(this.bin, { recursive: true, mode: 0o700 })
    const id = `${slug}-${new Date().toISOString().replace(/\D/g, '')}`
    renameSync(this.#path(slug), join(this.bin, id))
    return this.trashed(id)
  }

  /** What can still be restored, the last deleted first. What is too old is deleted for good on the way. */
  trash() {
    return (existsSync(this.bin) ? readdirSync(this.bin) : []).flatMap((id) => {
      const file = join(this.bin, id, 'board.json')
      let board
      try {
        board = JSON.parse(readFileSync(file, 'utf8'))
      } catch {}
      if (!SLUG.test(board?.slug ?? '') || !board.versions?.length) return [] // not a board, so not ours to delete
      if (!Date.parse(board.deleted)) {
        // Deleted by a version that promised to keep it: its three days start now.
        board.deleted = new Date().toISOString()
        this.#write(file, JSON.stringify(board, null, 1))
      }
      const until = Date.parse(board.deleted) + KEPT
      if (until <= Date.now()) {
        rmSync(join(this.bin, id), { recursive: true, force: true })
        return []
      }
      return { id, until: new Date(until).toISOString(), ...board }
    }).sort((a, b) => b.id.slice(-17).localeCompare(a.id.slice(-17)))
  }

  /** By its id in the trash, or by board name: then the last one deleted. */
  trashed(name) {
    const all = this.trash(), found = all.find((b) => b.id === name) ?? all.find((b) => b.slug === name)
    if (!found) throw new Refused(404, `There is no "${name}" in the trash`)
    return found
  }

  trashedSource(name) {
    const { id, versions } = this.trashed(name)
    return readFileSync(join(this.bin, id, `v${versions.at(-1).n}.html`), 'utf8')
  }

  /** Back with its comments. When a new board took its name, it comes back as <name>-2, so that neither is lost. */
  restore(name) {
    const { id, until, deleted, ...board } = this.trashed(name), was = board.slug
    for (let n = 2; this.has(board.slug); n++) board.slug = `${was.slice(0, 76)}-${n}`
    this.#write(join(this.bin, id, 'board.json'), JSON.stringify(board, null, 1))
    renameSync(join(this.bin, id), this.#path(board.slug))
    return board
  }

  #thread(board, id) {
    const thread = board.threads.find((t) => t.id === Number(id))
    if (!thread) throw new Refused(404, `Board "${board.slug}" has no thread ${id}`)
    return thread
  }

  /** Comments from the person. All of them are checked before any is kept. */
  comment(slug, comments) {
    if (!Array.isArray(comments) || !comments.length || comments.length > 100) throw new Refused(400, 'Send 1 to 100 comments')
    const board = this.get(slug), at = new Date().toISOString()
    for (const c of comments) {
      const message = { by: 'person', text: text(c.text, 'The comment', 10_000), at }
      if (c.thread != null) {
        const thread = this.#thread(board, c.thread)
        thread.messages.push(message)
        thread.read = thread.done = false
      } else {
        board.threads.push({
          id: (board.threads.at(-1)?.id ?? 0) + 1,
          key: typeof c.key === 'string' ? c.key.slice(0, 200) : null,
          label: typeof c.label === 'string' ? c.label.slice(0, 200) : '',
          version: Number.isInteger(c.version) ? c.version : board.versions.at(-1).n,
          read: false, done: false, messages: [message],
        })
      }
    }
    board.updated = at
    return this.#save(board)
  }

  reply(slug, id, { text: words, done = false }) {
    const board = this.get(slug), thread = this.#thread(board, id)
    board.updated = new Date().toISOString()
    // Only when the agent saw everything: the person may have written more in the meantime.
    if (thread.seen === thread.messages.length) thread.read = true
    thread.messages.push({ by: 'agent', text: text(words, 'The reply', 10_000), at: board.updated })
    thread.done = Boolean(done)
    return this.#save(board)
  }

  settle(slug, id, done) {
    const board = this.get(slug)
    this.#thread(board, id).done = Boolean(done)
    return this.#save(board)
  }

  /** Threads whose latest words from the person no agent has read. */
  unread(slugs) {
    return this.#threads(slugs, (t) => !t.read)
  }

  #threads(slugs, keep) {
    return (slugs.length ? slugs.map((s) => this.get(s)) : this.list()).flatMap((b) => b.threads.filter(keep).map((t) => ({ board: b.slug, title: b.title, latest: b.versions.at(-1).n, ...t })))
  }

  markRead(threads) {
    this.#mark(threads, (thread) => (thread.read = true))
  }

  /** Threads for an agent that asks instead of waiting. They stay unread, since they may be another agent's; answering what was seen makes them read. */
  look(slugs, all) {
    const threads = this.#threads(slugs, (t) => all || !t.done)
    this.#mark(threads.filter((t) => !t.read && t.seen !== t.messages.length), (thread) => (thread.seen = thread.messages.length))
    return threads
  }

  #mark(threads, change) {
    for (const slug of new Set(threads.map((t) => t.board))) {
      const board = this.get(slug)
      for (const t of threads) if (t.board === slug) change(this.#thread(board, t.id))
      this.#save(board)
    }
  }
}
