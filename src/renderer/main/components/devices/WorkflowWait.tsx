// SPDX-License-Identifier: MIT
import { useState } from 'react'
import { observer } from 'mobx-react-lite'
import { defaultWaitMs, desktopAccess, parseStep, type WorkflowStep } from 'common/automation/workflow'
import { t } from 'common/util'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import Style from './AutomationPanel.module.scss'

interface Props {
  step?: Extract<WorkflowStep, { action: 'wait_clickable' }>
  controls: string[]
  save: (step: WorkflowStep) => void
  close: () => void
}

export const WorkflowWait = observer(function WorkflowWait({ step, controls, save, close }: Props) {
  const [control, setControl] = useState(step?.control ?? controls[0] ?? '')
  const [timeout, setTimeoutValue] = useState(String(step?.timeoutMs ?? defaultWaitMs))
  const [invalid, setInvalid] = useState(false)
  const missing = !controls.includes(control)
  const apply = () => {
    try {
      save(parseStep({ ...step, action: 'wait_clickable', control, timeoutMs: Number(timeout) }, desktopAccess))
    } catch {
      setInvalid(true)
    }
  }
  return (
    <Dialog
      title={t('flowWaitClickable')}
      size="compact"
      onDismiss={close}
      footer={
        <DialogFooter>
          <button type="button" data-tone="primary" data-action="flow-save-wait" disabled={missing} onClick={apply}>
            {t(step ? 'save' : 'flowAdd')}
          </button>
          <button type="button" onClick={close}>{t('cancel')}</button>
        </DialogFooter>
      }
    >
      <div className={Style.tapEditor} onChange={() => setInvalid(false)}>
        <p>{t('flowWaitClickableHint')}</p>
        <label>
          {t('flowControlSelect')}
          <select data-flow="wait-control" value={control} onChange={e => setControl(e.currentTarget.value)}>
            {missing && <option disabled value={control}>{control}</option>}
            {controls.map(alias => <option key={alias} value={alias}>{alias}</option>)}
          </select>
        </label>
        {missing && <p role="alert">{t('flowWaitNeedsControl')}</p>}
        <label>
          {t('flowWaitLimit')}
          <input data-flow="wait-timeout" type="number" min="1" max="60000" value={timeout}
            onChange={e => setTimeoutValue(e.currentTarget.value)} />
        </label>
        {invalid && <p role="alert">{t('flowWaitInvalid')}</p>}
      </div>
    </Dialog>
  )
})
