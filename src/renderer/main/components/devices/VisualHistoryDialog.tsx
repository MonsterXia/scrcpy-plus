// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import ConfirmDialog from 'share/renderer/dialog/ConfirmDialog'
import type { WorkflowResponse } from 'common/automation/desktopWorkflow'
import type { VisualChoice } from 'common/automation/visualHistory'
import { visualLabels, visualMap } from 'common/automation/visualLabels'
import { t } from 'common/util'
import Style from './VisualHistoryDialog.module.scss'

type Row = NonNullable<WorkflowResponse['visuals']>[number]
type Filter = 'version' | 'script' | 'step'
const filters = { version: () => t('visualVersions'), script: () => t('visualScripts'), step: () => t('visualSteps') }

export const VisualHistoryDialog = observer(function VisualHistoryDialog({ close }: { close: () => void }) {
  const [rows, setRows] = useState<Row[]>([])
  const [filter, setFilter] = useState({ version: '', script: '', step: '' })
  const [choices, setChoices] = useState<VisualChoice[]>([])
  const [remove, setRemove] = useState<Row>()
  const [preview, setPreview] = useState<WorkflowResponse['visualPreview']>()
  const [status, setStatus] = useState<WorkflowResponse['exportStatus']>()
  const previewButton = useRef<HTMLButtonElement>(null)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState(false)
  const visible = rows.filter(row =>
    (!filter.version || row.version === filter.version) && (!filter.script || row.script === filter.script) &&
    (!filter.step || row.index === Number(filter.step)))

  async function load(id?: string) {
    setRemove(undefined)
    setBusy(true)
    setError(false)
    try {
      const { visuals } = await main.phoneWorkflow(id ? { command: 'visual-delete', id } : { command: 'visual-list' })
      if (!visuals) throw Error()
      setRows(visuals)
      setChoices([])
      setFilter({ version: '', script: '', step: '' })
    } catch { setError(true) } finally { setBusy(false) }
  }
  useEffect(() => { void load() }, [])

  function picker(key: Filter) {
    const keys = new Set(rows.map(row => key === 'step' ? String(row.index) : row[key]))
    return <select aria-label={filters[key]()} data-flow={'filter-' + key} value={filter[key]} onChange={event => {
      setChoices([])
      setFilter({ ...filter, [key]: event.target.value })
    }}>
      <option value="">{filters[key]()}</option>
      {Array.from(keys, value => <option value={value} key={value}>
        {key === 'script' ? value.slice(0, 12) : key === 'step' ? t('visualStep', { index: value }) : value}
      </option>)}
    </select>
  }

  async function report() {
    if (busy) return
    setBusy(true)
    setError(false)
    setStatus(undefined)
    try {
      if (preview) {
        const response = await main.phoneWorkflow({ command: 'save-visual-report', token: preview.token })
        setStatus(response.exportStatus ?? 'failed')
      } else {
        const response = await main.phoneWorkflow({ command: 'preview-visual-report', choices })
        if (!response.visualPreview) throw Error()
        setPreview(response.visualPreview)
      }
    } catch {
      if (preview) setStatus('failed')
      else setError(true)
    } finally { setBusy(false) }
  }

  return <Dialog size="wide" title={t('visualHistory')} closeLabel={t('close')} onDismiss={busy ? undefined : close}
    footer={<DialogFooter>
      <button ref={previewButton} type="button" data-action="visual-preview" data-tone="primary" disabled={busy || !choices.length}
        onClick={() => void report()}>{t('visualReview', { count: choices.length })}</button>
      <button type="button" data-action="visual-close" disabled={busy} onClick={close}>{t('close')}</button>
    </DialogFooter>}>
    <div className={Style.history} data-flow="visual-history" inert={busy}>
      <p>{t('visualPrivacy')}</p>
      <div className={Style.filters}>{picker('version')}{picker('script')}{picker('step')}</div>
      {error && <p role="alert">{t('visualError')}</p>}
      {!visible.length && !error && <p role="status">{t(busy ? 'workspaceLoading' : 'visualEmpty')}</p>}
      {visible.map(row => {
        const { id } = row
        const labels = visualLabels(row)
        const map = visualMap(row)
        const selected = choices.find(choice => choice.id === id)
        const others = choices.filter(choice => choice.id !== id)
        return <article key={id} data-version={row.version}>
          <div className={Style.entry}>
            <div>
              <strong>{t('visualVersion')} · {row.version}</strong>
              <p>{new Date(row.capturedAt).toLocaleString()}</p>
              <p>{labels.identity}</p>
              <p>{t('baselineNote')} · {row.note}</p>
              {row.replaced && <small data-flow="baseline-changed">{t('visualReplaced')}</small>}
              <p>{labels.conditions}</p>
              <p>{labels.colors}</p>
              {labels.global.raw && <p>{labels.global.raw}</p>}
              <p>{labels.result}</p>
              {!!labels.local.length && <p data-global-verdict={labels.global.status}>
                {t('visualGlobal')} · {labels.global.text}
              </p>}
              {labels.local.map((area, i) => <p key={i} data-region-verdict={area.status}>{area.text}</p>)}
            </div>
            {row.cells ? <svg role="img" aria-label={t('visualLegend')} viewBox={map.viewBox}
              preserveAspectRatio="none" style={{ aspectRatio: row.width / row.height }}>
              <path fill="#db2450" d={map.path} />
            </svg> : <small data-flow="map-missing">{t('visualMissing')}</small>}
          </div>
          <div className={Style.select}>
            <label><input type="checkbox" data-flow="include-row" checked={!!selected} onChange={event =>
              setChoices(event.target.checked ? [...others, { id, map: false, note: false }] : others)} />
              {t('visualInclude')}</label>
            <label><input type="checkbox" data-flow="include-map" disabled={!selected || !row.cells}
              checked={!!selected?.map} onChange={event =>
                setChoices(choices.map(c => c.id === id ? { ...c, map: event.target.checked } : c))} />
              {t('visualIncludeMap')}</label>
            <label><input type="checkbox" data-flow="include-note" disabled={!selected}
              checked={!!selected?.note} onChange={event =>
                setChoices(choices.map(c => c.id === id ? { ...c, note: event.target.checked } : c))} />
              {t(row.critical?.length ? 'visualIncludeNames' : 'visualIncludeNote')}</label>
            <button type="button" data-action="visual-delete" onClick={() => setRemove(row)}>{t('visualDelete')}</button>
          </div>
        </article>
      })}
    </div>
    {remove && <ConfirmDialog visible title={t('visualDelete')}
      message={t('visualDeleteConfirm', { version: remove.version })} confirmLabel={t('visualDelete')}
      onCancel={() => setRemove(undefined)} onConfirm={() => void load(remove.id)} />}
    {preview && <Dialog title={t('visualReport')} size="wide" closeLabel={t('close')}
      restoreFocus={() => previewButton.current?.focus()}
      onDismiss={busy ? undefined : () => setPreview(undefined)} footer={<DialogFooter>
        <button type="button" data-tone="primary" data-action="visual-export" aria-disabled={busy}
          onClick={() => void report()}>{t('visualSaveReport')}</button>
        <button type="button" data-action="visual-back" disabled={busy}
          onClick={() => setPreview(undefined)}>{t('visualBack')}</button>
      </DialogFooter>}>
      <p>{t('visualPrivacy')}</p>
      <iframe tabIndex={0} title={t('visualReport')} className={Style.preview}
        data-flow="visual-preview" sandbox="" srcDoc={preview.html} />
      {status && <p role="status" data-flow="visual-export-status" data-status={status}>
        {t(status === 'saved' ? 'visualSaved' : status === 'cancelled' ? 'visualCancelled' : 'visualError')}
      </p>}
    </Dialog>}
  </Dialog>
})
