// SPDX-License-Identifier: MIT
import { useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import { parseWorkflow, variableNames, type Workflow } from 'common/automation/workflow'
import { copyText } from 'share/renderer/lib/clipboard'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { ReproductionNotice } from './WorkflowReproduction'
import Style from './AutomationPanel.module.scss'

interface Props {
  active: boolean
  script: Workflow
  change: (script: Workflow) => void
  imported: (script: Workflow) => void
  close: () => void
}

const messages = {
  invalid: () => t('flowBadJson'),
  read: () => t('flowFileReadError'),
  format: () => t('flowFileInvalid'),
  write: () => t('flowFileWriteError'),
  exists: () => t('flowFileExists'),
  saved: () => t('flowFileSaved'),
  copied: () => t('flowCopied'),
  copyFailed: () => t('flowCopyFailed'),
}

type Preview = { mode: 'import' | 'export'; script: Workflow }

export const WorkflowJson = observer(function WorkflowJson({ active, script, change, imported, close }: Props) {
  const [value, setValue] = useState(() => JSON.stringify(script, null, 2))
  const [message, setMessage] = useState<keyof typeof messages>()
  const [preview, setPreview] = useState<Preview>()
  const [pending, setPending] = useState(false)
  const importButton = useRef<HTMLButtonElement>(null)

  const replace = (next: Workflow) => {
    change(next)
    close()
  }
  const readDraft = (exporting: boolean) => {
    setMessage(undefined)
    try {
      const parsed = parseWorkflow(JSON.parse(value))
      if (exporting) setPreview({ mode: 'export', script: parsed })
      else replace(parsed)
    } catch {
      setMessage('invalid')
    }
  }
  const openFile = async () => {
    setPending(true)
    setMessage(undefined)
    try {
      const { imported, error } = await main.phoneWorkflow({ command: 'import-file' })
      if (error) setMessage(error === 'INVALID_ARGUMENT' ? 'format' : 'read')
      else if (imported) {
        try { setPreview({ mode: 'import', script: parseWorkflow(imported) }) }
        catch { setMessage('format') }
      }
    } catch {
      setMessage('read')
    } finally {
      setPending(false)
    }
  }
  const saveFile = async (script: Workflow) => {
    setPending(true)
    try {
      const { exportStatus, error } = await main.phoneWorkflow({ command: 'export-file', script })
      if (exportStatus === 'saved') setMessage('saved')
      else if (exportStatus !== 'cancelled') setMessage(error === 'BUSY' ? 'exists' : 'write')
    } catch {
      setMessage('write')
    } finally {
      setPending(false)
      setPreview(undefined)
    }
  }
  const dismiss = () => setPreview(undefined)
  const importing = preview?.mode === 'import'
  return (
    <div className={Style.raw}>
      <p>{t('flowRawHint')}</p>
      <textarea
        value={value}
        spellCheck={false}
        aria-label={t('flowRawLabel')}
        data-flow="json"
        maxLength={262144}
        onChange={(e) => {
          setValue(e.currentTarget.value)
          setMessage(undefined)
        }}
      />
      <div className={Style.bar}>
        <button type="button" data-action="flow-apply" className={Style.primary} onClick={() => readDraft(false)}>
          {t('flowApply')}
        </button>
        <button type="button" data-action="flow-copy"
          onClick={async () => setMessage(await copyText(value) ? 'copied' : 'copyFailed')}>
          {t('flowCopy')}
        </button>
        <button ref={importButton} type="button" data-action="flow-import-file" aria-haspopup="dialog" disabled={pending}
          onClick={() => void openFile()}>
          {t('flowImportFile')}
        </button>
        <button type="button" data-action="flow-export-file" aria-haspopup="dialog" disabled={pending}
          onClick={() => readDraft(true)}>
          {t('flowExportFile')}
        </button>
        <button type="button" data-action="flow-close-json" onClick={close}>
          {t('cancel')}
        </button>
      </div>
      {message && <p role={message === 'copied' || message === 'saved' ? 'status' : 'alert'}>{messages[message]()}</p>}
      {/* File reads may finish after the user leaves this mounted panel. */}
      {active && preview && (
        <Dialog
          title={t(importing ? 'flowImportFile' : 'flowExportFile')}
          restoreFocus={importing ? () => importButton.current?.focus() : undefined}
          onDismiss={pending ? undefined : dismiss}
          footer={
            <DialogFooter>
              <button
                type="button"
                data-tone="primary"
                data-action={importing ? 'flow-confirm-import' : 'flow-confirm-export'}
                disabled={pending}
                onClick={() => {
                  if (!importing) return void saveFile(preview.script)
                  imported(preview.script)
                  close()
                }}
              >
                {t(importing ? 'flowConfirmImport' : 'flowConfirmExport')}
              </button>
              <button type="button" data-confirm-cancel disabled={pending} onClick={dismiss}>
                {t('cancel')}
              </button>
            </DialogFooter>
          }
        >
          <p>{t(importing ? 'flowImportPreview' : 'flowExportPreview')}</p>
          {preview.script.reproduction && <ReproductionNotice origin={preview.script.reproduction}
            count={preview.script.steps.length} targets={[]} />}
          <strong>{t('flowFileSummary', {
            steps: preview.script.steps.length,
            variables: variableNames(preview.script.steps).length,
          })}</strong>
          <pre className={Style.filePreview} data-flow="file-preview" tabIndex={0}>
            {JSON.stringify(preview.script, null, 2)}
          </pre>
        </Dialog>
      )}
    </div>
  )
})
