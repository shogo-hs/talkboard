import { AlertDialog } from '@astryxdesign/core/AlertDialog'
import { Button } from '@astryxdesign/core/Button'
import { useEffect, useRef, useState } from 'react'
import { exportBoard } from './api.ts'
import { t } from './words.ts'

/** The file is made while the person reads what will be in it, so that saving follows the press at once: some browsers refuse it later. */
export function Export({ slug, n, slides }: { slug: string; n: number; slides: boolean }) {
  const [open, setOpen] = useState(false)
  const [made, setMade] = useState<{ file: Blob; kept: number }>()
  const [failed, setFailed] = useState(false)
  const frame = useRef<HTMLIFrameElement>(null)
  const making = open && !made && !failed

  useEffect(() => (setMade(undefined), setFailed(false)), [open, n])
  useEffect(() => {
    if (!making) return
    let left = false
    const fail = () => !left && setFailed(true)
    const late = setTimeout(fail, 30000)
    const hear = ({ source, data }: MessageEvent) => {
      if (!frame.current || source !== frame.current.contentWindow || data?.tb !== 1) return
      if (data.type === 'ready') frame.current.contentWindow!.postMessage({ tb: 1, type: 'still' }, '*')
      if (data.type !== 'still') return
      clearTimeout(late)
      exportBoard(slug, n, String(data.html)).then(({ html, kept }) => !left && setMade({ file: new Blob([html], { type: 'text/html' }), kept }), fail)
    }
    addEventListener('message', hear)
    return () => (removeEventListener('message', hear), clearTimeout(late), void (left = true))
  }, [making, slug, n])

  const save = () => {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(made!.file)
    link.download = `${slug}-export.html`
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 60000)
    setOpen(false)
  }
  return (
    <>
      <Button size="lg" variant="ghost" label={t.export} onClick={() => setOpen(true)} />
      <AlertDialog isOpen={open} onOpenChange={setOpen} title={t.exportAsk} cancelLabel={t.cancel} actionVariant="primary"
        description={failed ? t.exportFailed : [t.exportNote, made && t.exportSize(made.file.size), made?.kept && t.exportKept(made.kept)].filter(Boolean).join(' ')}
        actionLabel={failed ? t.again : t.exportYes} isActionLoading={making} onAction={failed ? () => setFailed(false) : save} />
      {/* Drawn once more at the width of a phone: what the file shows where no scripts run. In view, or browsers let it wait. */}
      {making && <iframe ref={frame} src={`/frame/${encodeURIComponent(slug)}/${n}?still`} sandbox="allow-scripts" title={t.export} className="still" style={{ width: slides ? 1000 : 390 }} aria-hidden tabIndex={-1} />}
    </>
  )
}
