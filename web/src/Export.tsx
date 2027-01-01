import { AlertDialog } from '@astryxdesign/core/AlertDialog'
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu'
import { useEffect, useRef, useState } from 'react'
import { boardPdf, exportBoard, Failed } from './api.ts'
import { t } from './words.ts'

/** The file is made while the person reads what will be in it, so that saving follows the press at once: some browsers refuse it later. */
export function Export({ slug, n, slides }: { slug: string; n: number; slides: boolean }) {
  const [kind, setKind] = useState<'pdf' | 'html'>('pdf')
  const [open, setOpen] = useState(false)
  const [made, setMade] = useState<{ file: Blob; kept: number }>()
  const [failed, setFailed] = useState<string>()
  const frame = useRef<HTMLIFrameElement>(null)
  const making = open && !made && !failed

  useEffect(() => (setMade(undefined), setFailed(undefined)), [open, n])
  useEffect(() => {
    if (!making) return
    let left = false
    const fail = (e?: unknown) => !left && setFailed(e instanceof Failed && e.status === 501 ? t.exportNoBrowser : t.exportFailed)
    if (kind === 'pdf') {
      boardPdf(slug, n).then((file) => !left && setMade({ file, kept: 0 }), fail)
      return () => void (left = true)
    }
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
  }, [making, kind, slug, n])

  const save = () => {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(made!.file)
    link.download = kind === 'pdf' ? `${slug}.pdf` : `${slug}-export.html`
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 60000)
    setOpen(false)
  }
  return (
    <>
      <DropdownMenu button={{ size: 'lg', variant: 'ghost', label: t.export }} hasChevron={false} alignment="end" menuWidth={180}
        items={(['pdf', 'html'] as const).map((k) => ({ id: k, label: k === 'pdf' ? t.exportPdf : t.exportHtml, onClick: () => (setKind(k), setOpen(true)) }))} />
      <AlertDialog isOpen={open} onOpenChange={setOpen} title={kind === 'pdf' ? t.exportPdfAsk : t.exportAsk} cancelLabel={t.cancel} actionVariant="primary"
        description={failed ?? [kind === 'pdf' ? t.exportPdfNote(slides) : t.exportNote, making && kind === 'pdf' && t.exportPdfMaking, made && t.exportSize(made.file.size), made?.kept && t.exportKept(made.kept)].filter(Boolean).join(' ')}
        actionLabel={failed ? t.again : t.exportYes} isActionLoading={making} onAction={failed ? () => setFailed(undefined) : save} />
      {/* Drawn once more at the width of a phone: what the file shows where no scripts run. In view, or browsers let it wait. */}
      {making && kind === 'html' && <iframe ref={frame} src={`/frame/${encodeURIComponent(slug)}/${n}?still`} sandbox="allow-scripts" title={t.export} className="still" style={{ width: slides ? 1000 : 390 }} aria-hidden tabIndex={-1} />}
    </>
  )
}
