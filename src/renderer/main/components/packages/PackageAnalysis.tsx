// SPDX-License-Identifier: MIT
import { useLayoutEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import type { AnalysisResult } from 'common/packageAnalysis'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import Report from './PackageReport'
import Comparison from './PackageComparison'
import Style from './PackageAnalysis.module.scss'

export default observer(function PackageAnalysis({ close }: { close: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  const second = useRef<HTMLInputElement>(null)
  const compare = useRef<HTMLButtonElement>(null)
  const pick = useRef<HTMLButtonElement>(null)
  const cancelButton = useRef<HTMLButtonElement>(null)
  const active = useRef<string | undefined>(undefined)
  const cancelled = useRef(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<AnalysisResult>()
  const [later, setLater] = useState<AnalysisResult>()
  const [dragging, setDragging] = useState(false)
  const cancel = () => {
    if (!active.current || cancelled.current) return
    cancelled.current = true
    void main.cancelPackageAnalysis(active.current).catch(() => {})
  }
  useLayoutEffect(() => {
    // Even a drop outside the target must never reach the device installer.
    const prevent = (event: DragEvent) => event.preventDefault()
    document.addEventListener('drop', prevent, true)
    document.addEventListener('dragover', prevent, true)
    return () => {
      document.removeEventListener('drop', prevent, true)
      document.removeEventListener('dragover', prevent, true)
      cancel()
      active.current = undefined
    }
  }, [])
  useLayoutEffect(() => {
    if (busy) cancelButton.current?.focus()
    else if (later) compare.current?.focus()
    else if (result) pick.current?.focus()
  }, [busy, result, later])

  async function read(files: FileList | null, comparing = false) {
    setDragging(false)
    if (active.current || !files?.length) return
    const publish = comparing ? setLater : setResult
    setLater(undefined)
    if (files.length !== 1 || !/\.(apk|hap|ipa)$/i.test(files[0].name)) {
      publish({ error: 'unsupported' })
      return
    }
    const id = crypto.randomUUID()
    active.current = id
    cancelled.current = false
    if (!comparing) setResult(undefined)
    setBusy(true)
    let response: AnalysisResult
    try { response = await main.analyzePackage(id, files[0]) }
    catch { response = { error: 'invalid' } }
    if (active.current !== id) return
    active.current = undefined
    // A completed IPC response may still be in transit when Cancel is pressed.
    publish(cancelled.current ? { error: 'cancelled' } : response)
    setBusy(false)
  }
  const errors = {
    invalid: t('pkgInvalid'), limit: t('pkgLimit'), unsupported: t('pkgUnsupported'),
    busy: t('pkgBusy'), cancelled: t('pkgCancelled'),
  }
  const before = result && 'report' in result ? result.report : undefined
  const after = later && 'report' in later ? later.report : undefined
  const error = later && 'error' in later ? later.error : result && 'error' in result ? result.error : undefined
  return <Dialog title={t('pkgTitle')} size="wide" onDismiss={busy ? cancel : close}
    contentClassName={Style.content} footer={<DialogFooter>
      {busy ? <button ref={cancelButton} type="button" data-action="package-cancel" onClick={cancel}>{t('cancel')}</button>
        : <button type="button" data-action="package-close" onClick={close}>{t('close')}</button>}
    </DialogFooter>}>
    <div data-package="drop" className={Style.drop} data-dragging={dragging}
      onDragOver={() => setDragging(true)} onDragLeave={() => setDragging(false)}
      onDrop={event => void read(event.dataTransfer.files)}>
      <div><strong>{t('pkgDrop')}</strong><p>{t('pkgOffline')}</p></div>
      <input ref={input} type="file" data-package="file" hidden accept=".apk,.hap,.ipa" onChange={event => {
        void read(event.currentTarget.files)
        event.currentTarget.value = ''
      }} />
      <button type="button" ref={pick} disabled={busy} data-action="package-pick"
        onClick={() => input.current?.click()}>{t('pkgChoose')}</button>
    </div>
    {before && <div className={Style.comparison}>
      <p>{t('pkgCompareBase')}</p>
      <input ref={second} type="file" data-package="file-next" hidden accept=".apk,.hap,.ipa" onChange={event => {
        void read(event.currentTarget.files, true)
        event.currentTarget.value = ''
      }} />
      <button type="button" ref={compare} disabled={busy} data-action="package-next"
        onClick={() => second.current?.click()}>{t('pkgCompare')}</button>
      {after && <button type="button" data-action="package-back" onClick={() => setLater(undefined)}>{t('pkgReturn')}</button>}
    </div>}
    {busy && <p role="status">{t('pkgWorking')}</p>}
    {error && (error === 'cancelled' ? <p role="status" data-package="cancelled">{errors.cancelled}</p>
      : <p role="alert" data-package="error">{errors[error]}</p>)}
    {before && !busy && (after
      ? <Comparison before={before} after={after} />
      : <Report report={before} />)}
  </Dialog>
})
