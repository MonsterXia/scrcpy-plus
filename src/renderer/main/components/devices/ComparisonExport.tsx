// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { t } from 'common/util'
import type { Column } from './CompareScreens'
import { renderSheet } from './comparisonSheet'
import Style from './CompareScreens.module.scss'

export const ComparisonExport = observer(function ComparisonExport({ columns, close }: {
  columns: Column[]; close: () => void
}) {
  const [items, setItems] = useState(() => columns.map(({ session, shot }) => ({
    name: session.platform === 'android' ? 'Android' : session.platform === 'ios' ? 'iOS' : 'HarmonyOS',
    note: '', included: true, png: shot.status === 'captured' ? shot.png : undefined,
  })))
  const [preview, setPreview] = useState<{ url: string; blob: Blob }>()
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const pending = useRef<AbortController | undefined>(undefined)
  const selected = items.filter(item => item.included)
  useEffect(() => () => pending.current?.abort(), [])
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url) }, [preview])

  function edit(index: number, patch: Partial<(typeof items)[number]>) {
    setItems(previous => previous.map((item, i) => i === index ? { ...item, ...patch } : item))
  }

  async function next() {
    if (pending.current) return
    const job = new AbortController()
    pending.current = job
    setFailed(false)
    setBusy(true)
    try {
      if (!preview) {
        const blob = await renderSheet(selected, t('sheetMissing'), job.signal)
        job.signal.throwIfAborted()
        setReady(false)
        setPreview({ blob, url: URL.createObjectURL(blob) })
      } else if (ready) {
        const bytes = new Uint8Array(await preview.blob.arrayBuffer())
        job.signal.throwIfAborted()
        const { canceled, filePath } = await main.showSaveDialog({
          defaultPath: 'comparison.png', filters: [{ name: 'PNG', extensions: ['png'] }],
        })
        if (canceled || !filePath || job.signal.aborted) return
        await node.writeFile(filePath, bytes, { mode: 0o600, flush: true })
        if (!job.signal.aborted) close()
      }
    } catch {
      if (!job.signal.aborted) setFailed(true)
    } finally {
      pending.current = undefined
      if (!job.signal.aborted) setBusy(false)
    }
  }

  return <Dialog title={t('sheetTitle')} size="wide" onDismiss={busy && preview ? undefined : close}
    footer={<DialogFooter>
      <button type="button" data-tone="primary" disabled={busy || (preview ? !ready :
        selected.length < 2 || selected.some(item => !item.name.trim()))} onClick={() => void next()}>
        {t(preview ? 'sheetSave' : 'sheetPreview')}
      </button>
      {preview && <button type="button" disabled={busy}
        onClick={() => { setPreview(undefined); setFailed(false) }}>{t('sheetEdit')}</button>}
      <button type="button" disabled={busy && !!preview} onClick={close}>{t('cancel')}</button>
    </DialogFooter>}>
    {failed && <p role="alert">{t('sheetError')}</p>}
    {preview ? <img className={Style.preview} src={preview.url} alt={t('sheetPreview')}
      onLoad={() => setReady(true)} onError={() => { setReady(false); setFailed(true) }} /> : <>
      <p className={Style.hint}>{t('sheetHint')}</p>
      {items.map((item, i) => <fieldset key={i} disabled={busy} className={Style.sheet}>
        <legend><label>
          <input type="checkbox" checked={item.included} disabled={busy}
            onChange={() => edit(i, { included: !item.included })} />
          {i + 1}. {columns[i].session.name}
        </label></legend>
        {!item.png && <span>{t('sheetMissing')}</span>}
        <label>{t('sheetAlias')}<input maxLength={48} value={item.name} disabled={!item.included}
          onChange={e => edit(i, { name: e.target.value })} /></label>
        <label>{t('sheetNote')}<input maxLength={100} value={item.note} disabled={!item.included}
          onChange={e => edit(i, { note: e.target.value })} /></label>
      </fieldset>)}
    </>}
  </Dialog>
})
