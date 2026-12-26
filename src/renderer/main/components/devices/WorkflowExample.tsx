// SPDX-License-Identifier: MIT
import { useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { exampleText, textExample } from 'common/automation/workflowExample'
import type { WorkflowStep } from 'common/automation/workflow'
import Style from './AutomationPanel.module.scss'

export const WorkflowExample = observer(function WorkflowExample({
  steps,
  load,
  close,
}: {
  steps: WorkflowStep[]
  load: (steps: WorkflowStep[]) => void
  close: () => void
}) {
  const existing = exampleText(steps)
  const [text, setText] = useState(existing ?? 'SPProof')
  const [wait, setWait] = useState(!!existing && steps.length === 2)
  const [replace, setReplace] = useState(false)
  const [invalid, setInvalid] = useState(false)
  const apply = () => {
    try {
      const script = textExample(text, wait)
      load(script.steps)
      close()
    } catch {
      setInvalid(true)
    }
  }
  return (
    <Dialog
      title={t('flowExample')}
      onDismiss={close}
      footer={
        <DialogFooter>
          <button
            type="button"
            data-tone="primary"
            data-action="flow-example-load"
            disabled={!!steps.length && !replace}
            onClick={apply}
          >
            {t('flowExampleLoad')}
          </button>
          <button type="button" data-action="flow-example-cancel" onClick={close}>
            {t('cancel')}
          </button>
        </DialogFooter>
      }
    >
      <div className={Style.example} data-flow="example">
        <p>{t('flowExampleHint')}</p>
        <label>
          {t('flowExampleTarget')}
          <input
            type="text"
            data-flow="example-text"
            maxLength={255}
            autoComplete="off"
            value={text}
            onChange={(e) => {
              setText(e.currentTarget.value)
              setInvalid(false)
            }}
          />
        </label>
        <label>
          <input
            type="checkbox"
            data-flow="example-wait"
            checked={wait}
            onChange={(e) => setWait(e.currentTarget.checked)}
          />
          {t('flowExampleWait')}
        </label>
        {!!steps.length && (
          <label>
            <input
              type="checkbox"
              data-flow="example-replace"
              checked={replace}
              onChange={(e) => setReplace(e.currentTarget.checked)}
            />
            {t('flowExampleReplace')}
          </label>
        )}
        {invalid && <p role="alert">{t('flowExampleInvalid')}</p>}
      </div>
    </Dialog>
  )
})
