// SPDX-License-Identifier: MIT
import { useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import type { ReportPreview } from 'common/automation/desktopWorkflow'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import Style from './AutomationPanel.module.scss'

export const WorkflowExport = observer(function WorkflowExport({ runId }: { runId: number }) {
  const opener = useRef<HTMLButtonElement>(null)
  const [preview, setPreview] = useState<ReportPreview>()
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<'saved' | 'failed' | 'cancelled'>()
  async function request(command: 'preview-report' | 'save-report') {
    if (busy) return
    setBusy(true)
    setStatus(undefined)
    try {
      const result = await main.phoneWorkflow({ command, runId })
      if (result.preview) setPreview(result.preview)
      else {
        setStatus(result.exportStatus ?? 'failed')
        if (result.exportStatus === 'saved') setPreview(undefined)
      }
    } catch {
      setStatus('failed')
    } finally {
      setBusy(false)
    }
  }
  const close = () => {
    setPreview(undefined)
    setStatus(undefined)
  }
  const error = status === 'failed' && <p role="alert">{t('flowHtmlError')}</p>
  return (
    <>
      <button
        type="button"
        data-action="flow-html"
        ref={opener}
        disabled={busy}
        onClick={() => void request('preview-report')}
      >
        {t('flowHtmlExport')}
      </button>
      {status === 'saved' && <p role="status">{t('flowHtmlSaved')}</p>}
      {!preview && error}
      {preview && (
        <Dialog
          size="wide"
          title={t('flowHtmlPreview')}
          onDismiss={busy ? undefined : close}
          restoreFocus={() => opener.current?.focus()}
          footer={
            <DialogFooter>
              <button
                type="button"
                data-tone="primary"
                disabled={busy}
                data-action="flow-html-save"
                onClick={() => void request('save-report')}
              >
                {t('flowHtmlSave')}
              </button>
              <button
                type="button"
                disabled={busy}
                data-confirm-cancel
                data-action="flow-html-cancel"
                onClick={close}
              >
                {t('cancel')}
              </button>
            </DialogFooter>
          }
        >
          <div className={Style.preview} data-flow="preview">
            <p>{t('flowHtmlHint')}</p>
            {error}
            <h2>{preview.title}</h2>
            <p>{preview.run}</p>
            <p>{preview.summary}</p>
            {preview.devices.map((row) => (
              <section key={row.name}>
                <h3>
                  {row.name} · {row.verdict} <small>{row.time}</small>
                </h3>
                {row.steps.map((step) => (
                  <div key={step.action} className={step.ok === false ? Style.danger : undefined}>
                    <span>{step.action}</span>
                    <span>{step.result}</span>
                    <small>{step.time}</small>
                  </div>
                ))}
                {row.notes.map((note) => (
                  <p key={note}>{note}</p>
                ))}
              </section>
            ))}
          </div>
        </Dialog>
      )}
    </>
  )
})
