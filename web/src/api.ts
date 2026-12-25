export type Message = { by: 'person' | 'agent'; text: string; at: string }
export type Thread = { id: number; key: string | null; label: string; version: number; read: boolean; done: boolean; messages: Message[] }
export type Board = { slug: string; title: string; updated: string; watched: boolean; versions: { n: number; at: string; note: string }[]; threads: Thread[] }
export type Listed = Omit<Board, 'threads'> & { open: number; answered: number }
export type Draft = { key: string | null; label: string; text: string; version: number; thread?: number }

export class Failed extends Error {
  status: number
  constructor(status: number) {
    super(`HTTP ${status}`)
    this.status = status
  }
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, body === undefined ? undefined : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  if (!res.ok) throw new Failed(res.status)
  return res.json()
}
const at = (slug: string) => `/api/boards/${encodeURIComponent(slug)}`

export const listBoards = () => call<Listed[]>('/api/boards')
export const getBoard = (slug: string) => call<Board>(at(slug))
export const sendComments = (slug: string, comments: Draft[]) => call<Board>(`${at(slug)}/comments`, { comments })
export const settle = (slug: string, id: number, done: boolean) => call<Board>(`${at(slug)}/done/${id}`, { done })

/** Calls `onChange` when a board changes and after every reconnection, since events sent meanwhile are gone. */
export function follow(onChange: () => void, onLine: (up: boolean) => void) {
  const source = new EventSource('/api/events')
  source.onopen = () => (onLine(true), onChange())
  source.onmessage = onChange
  source.onerror = () => onLine(false)
  return () => source.close()
}
