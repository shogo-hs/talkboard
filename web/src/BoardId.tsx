import { Icon } from '@astryxdesign/core/Icon'
import { useEffect, useState } from 'react'
import { t } from './words.ts'

/** Browsers offer `navigator.clipboard` only over HTTPS and on the machine itself, and a phone on the same Wi-Fi opens the page over plain HTTP. */
async function copy(text: string) {
  if (navigator.clipboard) return navigator.clipboard.writeText(text)
  const before = document.activeElement as HTMLElement | null
  const box = Object.assign(document.createElement('textarea'), { value: text, readOnly: true })
  box.style.cssText = 'position: fixed; top: 0; opacity: 0; font-size: 16px'
  document.body.append(box)
  box.select()
  const done = document.execCommand('copy')
  box.remove()
  before?.focus({ preventScroll: true })
  if (!done) throw new Error('not copied')
}

/** The name that every command takes. Pressed, it is on the clipboard, for the person to hand to an agent. */
export function BoardId({ slug }: { slug: string }) {
  const [said, setSaid] = useState('')
  useEffect(() => {
    if (!said) return
    const timer = setTimeout(() => setSaid(''), 2000)
    return () => clearTimeout(timer)
  }, [said])
  return (
    <>
      <button type="button" className="board-id" aria-label={t.copyId(slug)} title={t.copyId(slug)} data-id={slug} data-said={said || undefined} onClick={() => copy(slug).then(() => setSaid(t.copied), () => setSaid(t.copyFailed))}>
        <Icon icon={said === t.copied ? 'check' : 'copy'} size="sm" />
        <span>{t.id}</span>
        <span>{slug}</span>
      </button>
      <span className="heard" role="status">{said}</span>
    </>
  )
}
