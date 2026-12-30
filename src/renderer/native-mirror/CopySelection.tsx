import { useEffect, useRef, useState } from 'react'
import type { MirrorSelectionStatus } from 'common/types'
import { t } from 'common/util'
import Style from '../screencast/components/Toolbar.module.scss'

function hint(result?: MirrorSelectionStatus) {
  switch (result) {
    case 'copied': return t('mirrorSelectionCopied')
    case 'empty': return t('mirrorSelectionEmpty')
    case 'unavailable': return t('mirrorSelectionFailed')
    case 'unsupported': return t('mirrorSelectionUnsupported')
    case 'cancelled': return t('mirrorSelectionCancelled')
    case 'timeout': return t('mirrorSelectionTimeout')
    case 'busy': return t('mirrorSelectionBusy')
    case 'write-failed': return t('mirrorSelectionRejected')
    default: return t('mirrorSelectionHint')
  }
}

export default function CopySelection({ active, busy, setBusy }: {
  active: boolean
  busy: boolean
  setBusy: (busy: boolean) => void
}) {
  const [result, setResult] = useState<MirrorSelectionStatus>()
  const pending = useRef<'copy' | 'cancelling' | undefined>(undefined)

  function cancel() {
    if (pending.current !== 'copy') return
    // A clipboard write may have already reached the OS. Only the original
    // request knows whether it was cancelled before dispatch.
    pending.current = 'cancelling'
    void main.nativeMirrorSelection('cancel').catch(() => {})
  }

  useEffect(() => {
    if (!active) { setResult(undefined); return }
    window.addEventListener('blur', cancel)
    return () => {
      window.removeEventListener('blur', cancel)
      cancel()
    }
  }, [active])

  async function copy() {
    if (!active) return
    if (pending.current) { cancel(); return }
    pending.current = 'copy'
    setBusy(true)
    setResult(undefined)
    const status = await main.nativeMirrorSelection('copy').catch(() => 'unavailable' as const)
    pending.current = undefined
    setResult(status)
    setBusy(false)
  }

  return <>
    <button type="button" className={Style.resetQuality} data-copy-selection={busy ? 'cancel' : 'copy'} disabled={!active}
      title={t('mirrorSelectionHint')} onClick={event => { if (event.isTrusted) void copy() }}>
      {t(busy ? 'mirrorSelectionCancel' : 'mirrorSelectionCopy')}
    </button>
    <span className={Style.modeHint} role="status">{busy ? t('mirrorSelectionBusy') : hint(result)}</span>
  </>
}
