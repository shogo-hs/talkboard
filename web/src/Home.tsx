import { AlertDialog } from '@astryxdesign/core/AlertDialog'
import { Button } from '@astryxdesign/core/Button'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useEffect, useState } from 'react'
import { deleteBoard, Failed, follow, listBoards, renameBoard, type Listed } from './api.ts'
import { t } from './words.ts'

export function Home() {
  const [boards, setBoards] = useState<Listed[]>()
  const [problem, setProblem] = useState('')
  const [leaving, setLeaving] = useState<Listed>() // the board the person is asked about
  const [naming, setNaming] = useState<Listed>() // the board the person gives another name
  useEffect(() => follow(
    () => listBoards().then((b) => (setBoards(b), setProblem(''))).catch((e) => setProblem(e instanceof Failed && e.status === 401 ? t.key : t.lost)),
    (up) => !up && setProblem(t.lost),
  ), [])
  return (
    <main className="home">
      <h1>{t.boards}</h1>
      {problem && <p className="problem" role="status">{problem}</p>}
      {boards?.length === 0 && <><p><strong>{t.none}</strong></p><p className="soft">{t.noneHow}</p></>}
      <ul>
        {boards?.map((b) => (
          <li key={b.slug}>
            <a href={`/${encodeURIComponent(b.slug)}`}>
              <span className="thumb"><iframe src={`/frame/${encodeURIComponent(b.slug)}/${b.versions.at(-1)!.n}?small`} sandbox="allow-scripts" loading="lazy" tabIndex={-1} aria-hidden title="" /></span>
              <strong lang={/[\u3040-\u30ff]/.test(b.title) ? 'ja' : undefined}>{b.title}</strong> {/* Japanese line breaking needs it */}
            </a>
            <div className="about">
              <span className="soft">
                <span>{t.version(b.versions.length)}</span>
                <span>{new Date(b.updated).toLocaleString('en', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                {b.answered > 0 ? <b className="ai">{t.answered(b.answered)}</b> : b.open > 0 && <b className="shu">{t.open(b.open)}</b>}
              </span>
              <Button variant="secondary" size="lg" label={t.rename} aria-label={`${t.rename}: ${b.title}`} onClick={() => setNaming(b)} />
              <Button variant="secondary" size="lg" label={t.remove} aria-label={`${t.remove}: ${b.title}`} onClick={() => setLeaving(b)} />
            </div>
          </li>
        ))}
      </ul>
      <Dialog isOpen={!!naming} onOpenChange={() => setNaming(undefined)} purpose="form" position={{ top: '10dvh', start: 'max(16px, calc(50vw - 200px))' }}>
        {naming && <Rename board={naming} close={() => setNaming(undefined)} renamed={(title) => setBoards((all) => all?.map((b) => (b.slug === naming.slug ? { ...b, title } : b)))} />}
      </Dialog>
      <AlertDialog isOpen={!!leaving} onOpenChange={() => setLeaving(undefined)} title={t.removeAsk(leaving?.title ?? '')} description={t.removeNote} cancelLabel={t.cancel} actionLabel={t.remove}
        onAction={() => deleteBoard(leaving!.slug).then(() => setBoards((all) => all?.filter((b) => b.slug !== leaving!.slug)), () => setProblem(t.removeFailed)).finally(() => setLeaving(undefined))} />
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
