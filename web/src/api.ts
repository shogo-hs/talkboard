export type Message = { by: 'person' | 'agent'; text: string; at: string }
export type Thread = { id: number; key: string | null; label: string; version: number; read: boolean; done: boolean; messages: Message[] }
export type Board = { slug: string; title: string; favorite?: boolean; updated: string; watched: boolean; versions: { n: number; at: string; note: string; slides?: true }[]; threads: Thread[] }
export type Listed = Omit<Board, 'threads'> & { open: number; replies?: Reply[] } // none from a server that has run since before they were sent
/** A thread that the agent spoke in last, and when. */
type Reply = { id: number; count: number; at: string; done: boolean }
export type Trashed = Omit<Board, 'threads' | 'watched'> & { id: string; until: string }
export type Draft = { key: string | null; label: string; text: string; version: number; thread?: number }

export class Failed extends Error {
  status: number
  constructor(status: number) {
    super(`HTTP ${status}`)
    this.status = status
  }
}

async function call<T>(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST'): Promise<T> {
  const res = await fetch(path, body === undefined ? { method } : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  if (!res.ok) throw new Failed(res.status)
  return res.json()
}
const at = (slug: string) => `/api/boards/${encodeURIComponent(slug)}`

export const listBoards = () => call<Listed[]>('/api/boards')
export const listTrash = () => call<Trashed[]>('/api/trash')
export const restoreBoard = (id: string) => call<Board>(`/api/trash/${encodeURIComponent(id)}/restore`, undefined, 'POST')
export const getBoard = (slug: string) => call<Board>(at(slug))
export const sendComments = (slug: string, comments: Draft[]) => call<Board>(`${at(slug)}/comments`, { comments })
export const settle = (slug: string, id: number, done: boolean) => call<Board>(`${at(slug)}/done/${id}`, { done })
/** One HTML file of a version. `still` is the drawing as the frame of this page gives it; `kept` counts the pictures that could not be cleaned. */
export const exportBoard = (slug: string, n: number, still: string) => call<{ html: string; kept: number }>(`${at(slug)}/export/${n}`, { still })
/** A version as PDF. The server draws it, which takes a few seconds. */
export const boardPdf = async (slug: string, n: number) => {
  const res = await fetch(`${at(slug)}/pdf/${n}`)
  if (!res.ok) throw new Failed(res.status)
  return res.blob()
}
export const renameBoard = (slug: string, title: string) => call<Board>(`${at(slug)}/title`, { title }, 'PUT')
export const setFavorite = (slug: string, favorite: boolean) => call<Board>(`${at(slug)}/favorite`, { favorite }, 'PUT')
/** Also forgets what this browser kept for the board, so that a new one with the same name starts clean. A board that is gone already, by a second press or from another tab, is deleted too. */
export const deleteBoard = (slug: string) => call(at(slug), undefined, 'DELETE').catch((e) => { if (e.status !== 404) throw e }).then(() => ['seen', 'kept', 'met'].forEach((k) => localStorage.removeItem(`talkboard-${k}-${slug}`)))

export function kept<T>(name: string, first: T): T {
  try {
    return JSON.parse(localStorage.getItem(name)!) ?? first
  } catch {
    return first
  }
}

/**
 * For each thread, when its last message that was open in this browser was written. A time, not a count: a board drawn again under the same name numbers its threads from 1 again.
 * Nothing is kept here until the page of the board has been open once.
 */
export const openedName = (slug: string) => `talkboard-opened-${slug}`
/** How many messages of a thread count as read where `openedName` has nothing yet: those the page had shown, or all of them if it was a page from before 0.16, which did not count. */
export function shownBefore(slug: string) {
  const met = kept<Record<number, number> | null>(`talkboard-met-${slug}`, null), rest = !met && kept(`talkboard-seen-${slug}`, 0) ? Infinity : 0
  return (id: number) => met?.[id] ?? rest
}
/** How many replies are marked as new on the page of this board, for the list. */
export function countNew({ slug, replies = [] }: Listed) {
  const met = kept<Record<number, number>>(`talkboard-met-${slug}`, {}), opened = kept<Record<number, string> | null>(openedName(slug), null), before = shownBefore(slug)
  return replies.filter((x) => (!x.done || x.count > (met[x.id] ?? Infinity)) && (opened ? (opened[x.id] ?? '') < x.at : x.count > before(x.id))).length
}

/**
 * Calls `onChange` at once, when a board changes, and after every reconnection, since events sent meanwhile are gone.
 * A page behind another tab only asks now and then: a browser opens six connections to one server for all its tabs together, and listening keeps one.
 */
export function follow(onChange: () => void, onLine: (up: boolean) => void) {
  let stop = () => {}
  const turn = () => {
    stop()
    if (document.visibilityState === 'hidden') {
      const timer = setInterval(onChange, 30_000)
      stop = () => clearInterval(timer)
      return
    }
    const source = new EventSource('/api/events')
    source.onopen = () => (onLine(true), onChange())
    source.onmessage = onChange
    source.onerror = () => onLine(false)
    stop = () => source.close()
  }
  turn()
  if (document.visibilityState === 'hidden') onChange() // opened in the background: drawn and named before somebody looks
  document.addEventListener('visibilitychange', turn)
  return () => (document.removeEventListener('visibilitychange', turn), stop())
}
