// SPDX-License-Identifier: MIT
import { useState } from 'react'
import { observer } from 'mobx-react-lite'
import { defaultWaitMs, desktopAccess, parseStep, type WorkflowStep } from 'common/automation/workflow'
import { t } from 'common/util'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import Style from './AutomationPanel.module.scss'

interface Props {
  action: 'wait_clickable' | 'wait_gone'
  step?: Extract<WorkflowStep, { action: Props['action'] }>
  controls: string[]
  save: (step: WorkflowStep) => void
  close: () => void
}

export const WorkflowWait = observer(function WorkflowWait({ action, step, controls, save, close }: Props) {
  const gone = action === 'wait_gone'
  const [byText, setByText] = useState(gone && (!step || 'text' in step))
  const [text, setText] = useState(step && 'text' in step ? step.text : '')
  const [control, setControl] = useState(step && 'control' in step ? step.control : controls[0] ?? '')
  const [timeout, setTimeoutValue] = useState(String(step?.timeoutMs ?? defaultWaitMs))
  const [invalid, setInvalid] = useState(false)
  const missing = !byText && !controls.includes(control)
  const apply = () => {
    try {
      save(parseStep({
        action,
        ...(byText ? { text: text.trim() } : { control }),
        timeoutMs: Number(timeout),
        ...(step?.platform && { platform: step.platform }),
        ...(step?.delayMs !== undefined && { delayMs: step.delayMs }),
      }, desktopAccess))
    } catch {
      setInvalid(true)
    }
  }
  return (
    <Dialog
      title={t(gone ? 'flowWaitGone' : 'flowWaitClickable')}
      size="compact"
      onDismiss={close}
      footer={
        <DialogFooter>
          <button type="button" data-tone="primary" data-action="flow-save-wait"
            disabled={missing || (byText && !text.trim())} onClick={apply}>
            {t(step ? 'save' : 'flowAdd')}
          </button>
          <button type="button" onClick={close}>{t('cancel')}</button>
        </DialogFooter>
      }
    >
      <div className={Style.tapEditor} onChange={() => setInvalid(false)}>
        <p>{t(gone ? 'flowWaitGoneHint' : 'flowWaitClickableHint')}</p>
        {gone && (
          <label>
            {t('flowWaitGoneTarget')}
            <select data-flow="wait-target" value={byText ? 'text' : 'control'}
              onChange={e => setByText(e.currentTarget.value === 'text')}>
              <option value="text">{t('flowText')}</option>
              <option value="control">{t('flowControlSelect')}</option>
            </select>
          </label>
        )}
        {byText ? (
          <label>
            {t('flowWaitGoneText')}
            <input data-flow="wait-text" autoComplete="off" maxLength={255} value={text}
              onChange={e => setText(e.currentTarget.value)} />
          </label>
        ) : (
          <label>
            {t('flowControlSelect')}
            <select data-flow="wait-control" value={control} onChange={e => setControl(e.currentTarget.value)}>
              {missing && <option disabled value={control}>{control}</option>}
              {controls.map(alias => <option key={alias} value={alias}>{alias}</option>)}
            </select>
          </label>
        )}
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
