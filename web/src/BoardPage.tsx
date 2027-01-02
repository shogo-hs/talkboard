import { Button } from '@astryxdesign/core/Button'
import { Selector } from '@astryxdesign/core/Selector'
import { TextArea } from '@astryxdesign/core/TextArea'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Failed, follow, getBoard, kept, openedName, sendComments, settle, shownBefore, type Board, type Draft, type Thread } from './api.ts'
import { BoardId } from './BoardId.tsx'
import { Export } from './Export.tsx'
import { t } from './words.ts'

type Target = { key: string | null; label: string }

/** State kept in this browser, so half-written comments survive a reload. */
function useKept<T>(name: string, first: T) {
  const [value, set] = useState(() => kept(name, first))
  useEffect(() => localStorage.setItem(name, JSON.stringify(value)), [name, value])
  return [value, set] as const
}

/** `all` less one of each in `gone`. */
const without = (all: Draft[], gone: Draft[]) => gone.reduce((left, d) => {
  const i = left.findIndex((x) => JSON.stringify(x) === JSON.stringify(d))
  return left.filter((_, j) => j !== i)
}, all)

export function BoardPage({ slug }: { slug: string }) {
  const [board, setBoard] = useState<Board>()
  const [problem, setProblem] = useState('')
  const [chosen, setChosen] = useState<number>() // an older version the person picked; undefined follows the latest
  const [seen, setSeen] = useKept(`talkboard-seen-${slug}`, 0)
  const draftsName = `talkboard-kept-${slug}`
  const [drafts, setDrafts] = useState(() => kept<Draft[]>(draftsName, []))
  const metName = `talkboard-met-${slug}`
  const [met, setMet] = useState(() => kept<Record<number, number>>(metName, {})) // how many messages of each thread this person had a chance to see
  const [before] = useState(() => shownBefore(slug))
  const [opened, setOpened] = useState(() => kept<Record<number, string>>(openedName(slug), {}))
  const [target, setTarget] = useState<Target>()
  const [panel, setPanel] = useState(false)
  const [drawn, setDrawn] = useState<{ keys: string[]; changed: string[] }>()
  const [showChanged, setShowChanged] = useState(false)
  const [visit, setVisit] = useState(-1) // which of the changed things was last jumped to
  const frame = useRef<HTMLIFrameElement>(null)
  const scroll = useRef<object>({ type: 'scroll', y: 0 }) // as the frame last told it
  const stage = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)

  const load = useCallback(() => getBoard(slug).then((b) => (setBoard(b), setProblem('')))
    .catch((e) => setProblem(!(e instanceof Failed) ? t.lost : e.status === 401 ? t.key : e.status === 404 ? t.missing : e.status === 500 ? t.damaged : t.lost)), [slug])
  useEffect(() => follow(load, (up) => !up && setProblem(t.lost)), [load])

  useEffect(() => {
    const sync = (e: StorageEvent) => (e.key === draftsName || e.key === null) && setDrafts(kept(draftsName, []))
    addEventListener('storage', sync)
    return () => removeEventListener('storage', sync)
  }, [draftsName])

  const latest = board?.versions.at(-1)?.n
  const shown = chosen ?? latest
  // A deleted board drawn again under the same name starts from version 1.
  useEffect(() => void (latest && seen > latest && setSeen(latest)), [latest, seen, setSeen])
  // What changed is measured from the version this person last saw, fixed when a version opens.
  const src = useMemo(() => shown && `/frame/${encodeURIComponent(slug)}/${shown}${seen && seen < shown ? `?since=${seen}` : ''}`, [slug, shown]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setDrawn(undefined), [src])

  // Slides keep their layout and are shrunk or enlarged as a whole: to the width of a phone, or so that one fits a larger screen.
  const slides = board?.versions.find((v) => v.n === shown)?.slides
  useLayoutEffect(() => {
    const el = stage.current
    if (!el || !slides) return setScale(1)
    const fit = () => setScale(Math.min(el.clientWidth / 1000, Math.max(1, el.clientHeight / 650)))
    const watch = new ResizeObserver(fit)
    watch.observe(el)
    fit()
    return () => watch.disconnect()
  }, [slides])

  const tell = useCallback((message: object) => frame.current?.contentWindow?.postMessage({ tb: 1, ...message }, '*'), [])
  useEffect(() => {
    const hear = ({ source, data }: MessageEvent) => {
      if (source !== frame.current?.contentWindow || data?.tb !== 1) return
      if (data.type === 'ready') {
        setDrawn({ keys: data.keys, changed: data.changed })
        setVisit(-1)
        tell(scroll.current) // a redraw must not lose the place the person was looking at
        setShowChanged(seen > 0 && seen < shown! && data.changed.length > 0 && data.changed.length * 2 <= data.keys.length)
        if (shown! > seen) setSeen(shown!)
      }
      if (data.type === 'scroll' && Number.isFinite(data.y)) scroll.current = data
      if (data.type === 'pick') {
        setTarget(typeof data.key === 'string' ? { key: data.key, label: String(data.label) } : undefined)
        if (typeof data.key === 'string') setPanel(true)
      }
    }
    addEventListener('message', hear)
    return () => removeEventListener('message', hear)
  }, [seen, shown, setSeen, tell])

  const threads = board?.threads ?? []
  // An agent can answer and resolve in one go. That answer stays with the open threads until the person has had it in front of them.
  // Resolving adds no message, so what the person resolves folds away at once, and so does what was over before this browser came.
  const open = threads.filter((x) => !x.done || (x.messages.at(-1)!.by === 'agent' && x.messages.length > (met[x.id] ?? Infinity)))
  /** Written down at once and added to what other tabs wrote; `met` itself follows only when no conversation would vanish from the screen. */
  const meet = (list: Thread[]) => {
    const counts = Object.fromEntries(list.map((x) => [x.id, x.messages.length]))
    localStorage.setItem(metName, JSON.stringify({ ...kept(metName, {}), ...counts }))
    return counts
  }
  const fresh = (x: Thread) => x.messages.at(-1)!.by === 'agent' && (opened[x.id] ?? '') < x.messages.at(-1)!.at
  const news = open.filter(fresh).length
  // The tab is all that is left of the page while the person works in another one.
  useEffect(() => void (board && (document.title = `${news ? `(${news}) ` : ''}${board.title} — talkboard`)), [board, news])
  /** Starts from what is stored, as another tab may have had more open, and newer. */
  const markOpened = (list: Thread[]) => {
    const all = kept<Record<number, string>>(openedName(slug), {})
    for (const { id, messages } of list) if ((all[id] ?? '') < messages.at(-1)!.at) all[id] = messages.at(-1)!.at
    localStorage.setItem(openedName(slug), JSON.stringify(all))
    setOpened(all)
  }
  useEffect(() => {
    const sync = (e: StorageEvent) => (e.key === openedName(slug) || e.key === null) && setOpened(kept(openedName(slug), {}))
    addEventListener('storage', sync)
    return () => removeEventListener('storage', sync)
  }, [slug])
  useLayoutEffect(() => {
    if (board && !localStorage.getItem(openedName(slug))) markOpened(threads.filter((x) => x.messages.length <= before(x.id)))
  }, [board]) // eslint-disable-line react-hooks/exhaustive-deps
  // A conversation on the screen is read, and so is what the agent adds to it there; not while the person looks at another tab or app.
  useEffect(() => {
    if (!target) return
    const look = () => document.visibilityState === 'visible' && markOpened(threads.filter((x) => x.key === target.key))
    look()
    document.addEventListener('visibilitychange', look)
    return () => document.removeEventListener('visibilitychange', look)
  }, [target?.key, board]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!board) return // shownBefore tells from what is stored whether the page has shown the board
    const counts = meet(threads.filter((x) => !x.done))
    setMet((old) => ({ ...old, ...counts }))
  }, [board]) // eslint-disable-line react-hooks/exhaustive-deps
  const now = useRef(threads)
  now.current = threads
  useEffect(() => {
    const sync = () => setMet(kept(metName, {}))
    if (!target) {
      addEventListener('storage', sync)
      return () => removeEventListener('storage', sync)
    }
    const read = () => meet(now.current.filter((x) => x.key === target.key))
    // Also comes before a reload, a closed tab and a link. What arrives while the page is hidden has not been read.
    const hide = () => document.visibilityState === 'hidden' && read()
    document.addEventListener('visibilitychange', hide)
    return () => (document.removeEventListener('visibilitychange', hide), read(), sync())
  }, [target?.key]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!drawn) return
    const marks = [...Map.groupBy([...open.map((x) => ({ key: x.key, answered: x.messages.at(-1)!.by === 'agent', fresh: fresh(x) })), ...drafts.filter((d) => !d.thread).map((d) => ({ key: d.key, answered: false, fresh: false }))], (x) => x.key)]
      .filter(([key]) => key).map(([key, list]) => {
        const n = list.filter((x) => x.fresh).length, answered = n > 0 || list.every((x) => x.answered)
        return { key, count: list.length, answered, old: answered && !n, title: n ? t.news(n) : t.talk(list.length) }
      })
    tell({ type: 'state', state: { marks, picked: target?.key ?? null, showChanged, pin: Math.max(1, 1 / scale) } })
  }, [drawn, board, met, opened, drafts, target, showChanged, scale, tell]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (target?.key && panel) tell({ type: 'reveal', key: target.key })
  }, [target, panel, tell])

  /** Jumps to the next changed thing; after the last one the marks go away. */
  const nextChange = () => {
    const next = showChanged ? visit + 1 : 0, key = drawn!.changed[next]
    setShowChanged(key !== undefined)
    setVisit(key === undefined ? -1 : next)
    if (key !== undefined) tell({ type: 'reveal', key })
  }

  const noticed = open.some((x) => x.read && x.messages.at(-1)!.by === 'person')
  /** Starts from what is stored, not from `drafts`: another tab of this board may have kept or sent comments since. */
  const change = (edit: (all: Draft[]) => Draft[]) => {
    const all = edit(kept(draftsName, []))
    localStorage.setItem(draftsName, JSON.stringify(all))
    setDrafts(all)
  }
  /** The board as the server answered it. On a slow connection something newer, such as a reply, may be on the screen by then. */
  const take = (b: Board) => setBoard((was) => (was && was.updated > b.updated ? was : b))
  /** What was kept for later and is on its way. It stays in the list until the server has it, and the next request leaves it out. */
  const leaving = useRef(new Map<Draft[], Promise<void>>())
  const send = async (more: Draft[] = []) => {
    const all = kept<Draft[]>(draftsName, []), list = without(all, [...leaving.current.keys()].flat())
    setDrafts(all)
    if (!list.length && !more.length) return void (await Promise.all(leaving.current.values()))
    const mine = sendComments(slug, [...list, ...more]).then((b) => {
      take(b)
      change((now) => without(now, list))
    }).finally(() => leaving.current.delete(list))
    leaving.current.set(list, mine)
    return mine
  }
  const onTarget = target ? open.filter((x) => x.key === target.key) : []
  const close = () => (setPanel(false), setTarget(undefined))
  const goTo = (x: Target) => (setTarget({ key: x.key, label: x.label }), setPanel(true))

  if (!board) return <main className="home"><p className="problem" role="status">{problem}</p></main>
  return (
    <div className={`page${panel ? ' with-panel' : ''}`}>
      <header>
        <a className="back" href="/">‹ {t.boards}</a>
        <h1>{board.title}</h1>
        <BoardId slug={slug} />
        {board.versions.length > 1 && (
          <Selector label="version" isLabelHidden variant="ghost" value={String(shown)} onChange={(v) => (setChosen(Number(v) === latest ? undefined : Number(v)), setTarget(undefined))}
            options={[...board.versions].reverse().map((v) => ({ value: String(v.n), label: `${t.version(v.n)}${v.n === latest ? t.latest : ''}`, description: v.note || undefined }))} />
        )}
        {shown && <Export slug={slug} n={shown} slides={!!slides} />}
      </header>

      <div className="stage" ref={stage}>
        {src && <iframe ref={frame} key={src} src={src} sandbox="allow-scripts allow-popups" title={board.title} style={slides && { width: `${100 / scale}%`, height: `${100 / scale}%`, transform: `scale(${scale})` }} />}
        {problem && <p className="problem floating" role="status">{problem}</p>}
      </div>

      <footer>
        {!threads.length && !drafts.length && !panel && <p className="soft">{t.hint}</p>}
        {drawn && drawn.changed.length > 0 && <Button size="lg" variant="ghost" label={t.changed(drawn.changed.length, visit + 1)} aria-pressed={showChanged} className="changed" onClick={nextChange} />}
        {threads.length > 0 && shown! > 1 && <p className="soft">{board.versions.find((v) => v.n === shown)?.note}</p>}
        {(news > 0 || !drafts.length || panel) && <Button size="lg" label={news ? t.news(news) : t.talk(open.length)} onClick={() => (panel ? close() : setPanel(true))} aria-expanded={panel} />}
        {drafts.length > 0 && !panel && <SendKept count={drafts.length} send={send} />}
      </footer>

      {panel && (
        <aside aria-label={t.ask}>
          <div className="panel-head">
            <p className={`status${board.watched || noticed ? ' here' : ''}`} role="status">{board.watched ? t.watching : noticed ? t.noticed : t.away}</p>
            <Button variant="ghost" size="lg" label={t.close} onClick={close} />
          </div>
          {target ? (
            <section>
              <h2>{target.key ? target.label : t.whole}</h2>
              {onTarget.map((x) => <Talk key={x.id} slug={slug} thread={x} take={take} />)}
              <Composer key={`${target.key}`} name={`talkboard-text-${slug}-${target.key}`} label={onTarget.length ? t.reply : t.ask} autoFocus={!onTarget.length}
                send={(text) => send([{ ...target, text, version: shown!, thread: onTarget.at(-1)?.id }])}
                keep={(text) => (change((all) => [...all, { ...target, text, version: shown!, thread: onTarget.at(-1)?.id }]), close())} />
            </section>
          ) : (
            <>
              {drafts.length > 0 && (
                <section>
                  <h2>{t.kept}</h2>
                  <ul className="kept">{drafts.map((d, i) => <li key={i}><b>{d.key ? d.label : t.whole}</b><p>{d.text}</p><Button variant="ghost" label={t.drop} onClick={() => change((all) => without(all, [d]))} /></li>)}</ul>
                  <SendKept count={drafts.length} send={send} />
                </section>
              )}
              {!open.length && !drafts.length && <p className="soft">{t.hint}</p>}
              {[...open].sort((a, b) => Number(fresh(b)) - Number(fresh(a))).map((x) => (
                <button key={x.id} className="row" onClick={() => goTo(x)}>
                  <b>{x.key ? x.label : t.whole}{fresh(x) && <> <span className="new">{t.fresh}</span></>}</b>
                  {x.key && drawn && !drawn.keys.includes(x.key) && <span className="soft">{t.gone(x.version)}</span>}
                  <span className={x.messages.at(-1)!.by === 'agent' ? 'say ai' : 'say shu'}>{x.messages.at(-1)!.text}</span>
                </button>
              ))}
              <Button label={t.wholeAsk} size="lg" onClick={() => setTarget({ key: null, label: '' })} />
              {threads.length > open.length && (
                <details onToggle={(e) => e.currentTarget.open && markOpened(threads.filter((x) => !open.includes(x)))}>
                  <summary>{t.settled(threads.length - open.length)}</summary>
                  {threads.filter((x) => !open.includes(x)).map((x) => <div key={x.id} className="done"><h3>{x.key ? x.label : t.whole}</h3><Talk slug={slug} thread={x} take={take} /></div>)}
                </details>
              )}
            </>
          )}
        </aside>
      )}
    </div>
  )
}

function SendKept({ count, send }: { count: number; send: () => Promise<void> }) {
  const [failed, setFailed] = useState(false)
  return <><Button variant="primary" size="lg" label={t.sendAll(count)} clickAction={() => send().catch(() => setFailed(true))} />{failed && <p className="problem" role="alert">{t.failed}</p>}</>
}

function Talk({ slug, thread, take }: { slug: string; thread: Thread; take: (b: Board) => void }) {
  const [failed, setFailed] = useState<boolean>() // what `done` stayed at
  // The change arrived after all, and only the answer to it was lost.
  if (failed !== undefined && failed !== thread.done) setFailed(undefined)
  const foot = useRef<HTMLDivElement>(null)
  const change = () => settle(slug, thread.id, !thread.done).then(take, () => {
    flushSync(() => setFailed(thread.done))
    const box = document.querySelector('.composer') // it lies over the end of a conversation that is scrolled up
    if (foot.current && box && foot.current.getBoundingClientRect().bottom > box.getBoundingClientRect().top) foot.current.scrollIntoView()
  })
  return (
    <div className="talk">
      {thread.messages.map((m, i) => (
        <div key={i} className={`message ${m.by === 'agent' ? 'ai' : 'shu'}`}>
          <span className="who">{m.by === 'agent' ? t.agent : t.you}{m.by === 'person' && i === thread.messages.length - 1 && !thread.done && ` · ${thread.read ? t.read : t.unread}`}</span>
          <p>{m.text}</p>
        </div>
      ))}
      <div className="settle" ref={foot}>
        <Button label={thread.done ? t.reopen : t.settle} clickAction={change} />
        {failed !== undefined && <p className="problem" role="alert">{t.notChanged}</p>}
      </div>
    </div>
  )
}

/** Comments on their way to the server, by the box they were written in. A box closes when the person moves on, and may be open again before the server answers. */
const onTheWay = new Map<string, Promise<string>>()
/** What was written in a box after its text was sent. All of it when the sent words were changed meanwhile: better twice than lost. */
const after = (now: string, sent: string) => (now.startsWith(sent) ? now.slice(sent.length).trimStart() : now)

function Composer({ name, label, autoFocus, send, keep }: { name: string; label: string; autoFocus: boolean; send: (text: string) => Promise<void>; keep: (text: string) => void }) {
  const [text, setText] = useKept(name, '')
  const [failed, setFailed] = useState(false)
  const [sending, setSending] = useState(() => onTheWay.has(name))
  const empty = !text.trim()
  // Drawn before the next key or click is handled: a key held down would find the sent words still in the box, and send them again.
  const arrive = () => onTheWay.get(name)?.then((sent) => flushSync(() => (setText((now) => after(now, sent)), setFailed(false), setSending(false))), () => (setFailed(true), setSending(false)))
  useLayoutEffect(() => void arrive(), []) // eslint-disable-line react-hooks/exhaustive-deps
  const go = () => {
    if (onTheWay.has(name)) return
    onTheWay.set(name, send(text).then(() => {
      localStorage.setItem(name, JSON.stringify(after(kept(name, ''), text))) // for a box that is closed by now
      return text
    }).finally(() => onTheWay.delete(name)))
    setSending(true)
    void arrive()
  }
  return (
    <div className="composer" onKeyDown={(e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !empty && go()}>
      <TextArea label={label} value={text} onChange={setText} placeholder={autoFocus ? t.placeholder : undefined} rows={autoFocus ? 3 : 2} hasAutoFocus={autoFocus} width="100%" status={failed ? { type: 'error', message: t.failed } : undefined} />
      <div className="actions">
        <Button size="lg" label={t.keep} isDisabled={empty || sending} onClick={() => (keep(text), setText(''))} />
        {/* Not clickAction: React ends all of those together, so a request without an answer would block this button too. isInterruptible only holds the spinner back for a moment. */}
        <Button size="lg" variant="primary" label={t.send} isDisabled={empty} isLoading={sending} isInterruptible onClick={go} />
      </div>
    </div>
  )
}
