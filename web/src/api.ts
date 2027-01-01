export type Message = { by: 'person' | 'agent'; text: string; at: string }
export type Thread = { id: number; key: string | null; label: string; version: number; read: boolean; done: boolean; messages: Message[] }
export type Board = { slug: string; title: string; favorite?: boolean; updated: string; watched: boolean; versions: { n: number; at: string; note: string; slides?: true }[]; threads: Thread[] }
export type Listed = Omit<Board, 'threads'> & { open: number; answered: number }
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
export const renameBoard = (slug: string, title: string) => call<Board>(`${at(slug)}/title`, { title }, 'PUT')
export const setFavorite = (slug: string, favorite: boolean) => call<Board>(`${at(slug)}/favorite`, { favorite }, 'PUT')
/** Also forgets what this browser kept for the board, so that a new one with the same name starts clean. */
export const deleteBoard = (slug: string) => call(at(slug), undefined, 'DELETE').then(() => ['seen', 'kept', 'met'].forEach((k) => localStorage.removeItem(`talkboard-${k}-${slug}`)))

/** Calls `onChange` when a board changes and after every reconnection, since events sent meanwhile are gone. */
export function follow(onChange: () => void, onLine: (up: boolean) => void) {
  const source = new EventSource('/api/events')
  source.onopen = () => (onLine(true), onChange())
  source.onmessage = onChange
  source.onerror = () => onLine(false)
  return () => source.close()
}
