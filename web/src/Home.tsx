import { AlertDialog } from '@astryxdesign/core/AlertDialog'
import { Button } from '@astryxdesign/core/Button'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useEffect, useState } from 'react'
import { countNew, deleteBoard, Failed, follow, listBoards, listTrash, renameBoard, restoreBoard, setFavorite, type Listed, type Trashed } from './api.ts'
import { BoardId } from './BoardId.tsx'
import { t } from './words.ts'

/** A list that follows the server. */
function useList<T>(get: () => Promise<T[]>) {
  const [items, setItems] = useState<T[]>()
  const [problem, setProblem] = useState('')
  const [failed, setFailed] = useState<{ text: string; at: number }>() // the last button that changed nothing
  useEffect(() => follow(
    () => get().then((all) => (setItems(all), setProblem(''), setFailed(undefined))).catch((e) => setProblem(e instanceof Failed && e.status === 401 ? t.key : t.lost)),
    (up) => !up && setProblem(t.lost),
  ), [get])
  const problems = <>
    {problem && <p className="problem" role="status">{problem}</p>}
    {failed && <p key={failed.at} className="problem failed" role="status">{failed.text}</p>}
  </>
  return { items, setItems, problems, fail: (text: string) => setFailed({ text, at: Date.now() }) }
}

const when = (at: string) => new Date(at).toLocaleString('en', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
const Thumb = ({ src }: { src: string }) => <span className="thumb"><iframe src={src} sandbox="allow-scripts" loading="lazy" tabIndex={-1} aria-hidden title="" /></span>
const Name = ({ children }: { children: string }) => <strong lang={/[\u3040-\u30ff]/.test(children) ? 'ja' : undefined}>{children}</strong> // Japanese line breaking needs it

const Star = () => <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden><path d="M12 3l2.7 5.8 6.3.7-4.7 4.3 1.3 6.2L12 16.9 6.4 20l1.3-6.2L3 9.5l6.3-.7z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" /></svg>

export function Trash() {
  const { items: boards, setItems, problems, fail } = useList(listTrash)
  const restore = (b: Trashed) => restoreBoard(b.id).then(() => setItems((all) => all?.filter((x) => x.id !== b.id)), () => fail(t.restoreFailed))
  return (
    <main className="home">
      <a className="back" href="/">‹ {t.boards}</a>
      <h1>{t.trash}</h1>
      {problems}
      {boards && <p className="soft">{boards.length ? t.trashNote : t.trashNone}</p>}
      <ul>
        {boards?.map((b) => (
          <li key={b.id}>
            <Thumb src={`/frame/trash/${encodeURIComponent(b.id)}`} />
            <Name>{b.title}</Name>
            <div className="about">
              <span className="soft">{t.until(when(b.until))}</span>
              <Button variant="secondary" size="lg" label={t.restore} aria-label={`${t.restore}: ${b.title}`} clickAction={() => restore(b)} />
            </div>
          </li>
        ))}
      </ul>
    </main>
  )
}

export function Home() {
  const { items: boards, setItems: setBoards, problems, fail } = useList(listBoards)
  const [leaving, setLeaving] = useState<Listed>() // the board the person is asked about
  const star = (b: Listed) => setFavorite(b.slug, !b.favorite).then(({ favorite }) => setBoards((all) => all?.map((x) => (x.slug === b.slug ? { ...x, favorite } : x))), () => fail(t.notChanged))
  const [naming, setNaming] = useState<Listed>() // the board the person gives another name
  const [, redraw] = useState({})
  useEffect(() => {
    const sync = () => redraw({}) // a reply was read in another tab
    addEventListener('storage', sync)
    return () => removeEventListener('storage', sync)
  }, [])
  const news = boards?.reduce((n, b) => n + countNew(b), 0)
  useEffect(() => void (document.title = `${news ? `(${news}) ` : ''}talkboard`), [news])
  return (
    <main className="home">
      <div className="top"><h1>{t.boards}</h1><Button variant="secondary" size="lg" label={t.trash} href="/?trash" /></div>
      {problems}
      {boards?.length === 0 && <><p><strong>{t.none}</strong></p><p className="soft">{t.noneHow}</p></>}
      <ul>
        {boards?.map((b) => (
          <li key={b.slug} className="starry">
            <a href={`/${encodeURIComponent(b.slug)}`}>
              <Thumb src={`/frame/${encodeURIComponent(b.slug)}/${b.versions.at(-1)!.n}?small`} />
              <Name>{b.title}</Name>
            </a>
            <Button className="star" variant="ghost" size="lg" isIconOnly icon={<Star />} label={`${t.favorite}: ${b.title}`} aria-pressed={!!b.favorite} clickAction={() => star(b)} />
            <BoardId slug={b.slug} />
            <div className="about">
              <span className="soft">
                <span>{t.version(b.versions.length)}</span>
                <span>{when(b.updated)}</span>
                {countNew(b) ? <b className="new">{t.news(countNew(b))}</b> : b.open > 0 && <b className={b.replies?.some((x) => !x.done) ? 'read' : 'shu'}>{t.open(b.open)}</b>}
              </span>
              <Button variant="secondary" size="lg" label={t.rename} aria-label={`${t.rename}: ${b.title}`} onClick={() => setNaming(b)} />
              {b.favorite ? <span className="locked">{t.locked}</span> : <Button variant="secondary" size="lg" label={t.remove} aria-label={`${t.remove}: ${b.title}`} onClick={() => setLeaving(b)} />}
            </div>
          </li>
        ))}
      </ul>
      <Dialog isOpen={!!naming} onOpenChange={() => setNaming(undefined)} purpose="form" position={{ top: '10dvh', start: 'max(16px, calc(50vw - 200px))' }}>
        {naming && <Rename board={naming} close={() => setNaming(undefined)} renamed={(title) => setBoards((all) => all?.map((b) => (b.slug === naming.slug ? { ...b, title } : b)))} />}
      </Dialog>
      <AlertDialog isOpen={!!leaving} onOpenChange={() => setLeaving(undefined)} title={t.removeAsk(leaving?.title ?? '')} description={t.removeNote} cancelLabel={t.cancel} actionLabel={t.removeYes}
        onAction={() => deleteBoard(leaving!.slug).then(() => setBoards((all) => all?.filter((b) => b.slug !== leaving!.slug)), () => fail(t.removeFailed)).finally(() => setLeaving(undefined))} />
    </main>
  )
}

function Rename({ board, close, renamed }: { board: Listed; close: () => void; renamed: (title: string) => void }) {
  const [title, setTitle] = useState(board.title)
  const [failed, setFailed] = useState(false)
  const empty = !title.trim()
  const save = () => renameBoard(board.slug, title).then((b) => (renamed(b.title), close()), () => setFailed(true))
  return (
    <div className="rename">
      <DialogHeader title={t.rename} />
      <TextInput label={t.renameLabel} description={t.renameNote} value={title} onChange={(v) => setTitle(v.slice(0, 200))} onEnter={() => !empty && void save()} size="lg" width="100%" hasAutoFocus hasClear enterKeyHint="done" status={failed ? { type: 'error', message: t.renameFailed } : undefined} />
      <div className="actions">
        <Button size="lg" label={t.cancel} onClick={close} />
        <Button size="lg" variant="primary" label={t.save} isDisabled={empty} clickAction={save} />
      </div>
    </div>
  )
}
