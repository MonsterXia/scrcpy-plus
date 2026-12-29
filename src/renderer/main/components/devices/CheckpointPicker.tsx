// SPDX-License-Identifier: MIT
import { useState } from 'react'
import { observer } from 'mobx-react-lite'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { t } from 'common/util'
import { actionNames, platformName } from 'common/automation/workflowLabels'
import type { WorkflowStep } from 'common/automation/workflow'
import { MAX_IMAGE_BYTES } from 'common/automation/protocol'
import Panel from './AutomationPanel.module.scss'
import Style from './CompareScreens.module.scss'

export const CheckpointPicker = observer(function CheckpointPicker({ steps, selected, change, disabled }: {
  steps: WorkflowStep[]
  selected: number[]
  change: (indices: number[]) => void
  disabled: boolean
}) {
  const [draft, setDraft] = useState<number[]>()
  const names = actionNames()
  const close = () => setDraft(undefined)
  const multiple = selected.length > 1
  return <>
    <label className={Panel.capture}>
      {t('checkpointAfter')}
      <select data-flow="checkpoint" disabled={disabled} value={multiple ? 'selected' : selected[0] ?? 0}
        onChange={({ target: { value } }) => {
          if (value === 'multiple') setDraft(selected)
          else change(value === '0' ? [] : [Number(value)])
        }}>
        <option value={0}>{t('checkpointOff')}</option>
        {multiple && <option value="selected" disabled>{t('checkpointCount', { count: selected.length })}</option>}
        {steps.length > 1 && <option value="multiple">{t('checkpointMultiple')}</option>}
        {steps.map((step, i) => <option key={i} value={i + 1}>{i + 1} · {names[step.action]}</option>)}
      </select>
    </label>
    {draft && <Dialog title={t('checkpointChoose')} closeLabel={t('close')} onDismiss={close}
      footer={<DialogFooter>
        <button type="button" data-tone="primary" data-action="checkpoint-apply"
          onClick={() => { change(draft.toSorted((a, b) => a - b)); close() }}>
          {draft.length ? t('checkpointUse', { count: draft.length }) : t('flowDeselect')}
        </button>
        <button type="button" onClick={close}>{t('cancel')}</button>
      </DialogFooter>}>
      <p className={Style.hint}>{t('checkpointBudget', { size: MAX_IMAGE_BYTES / 1024 / 1024 })}</p>
      {steps.map(({ action, platform }, i) => {
        const index = i + 1
        const checked = draft.includes(index)
        return <label key={index} className={Style.choice} data-step-choice="">
          <input type="checkbox" data-checkpoint-step={index} checked={checked}
            onChange={() => setDraft(checked ? draft.filter(n => n !== index) : [...draft, index])} />
          <span>{index} · {names[action]}</span>
          {platform && <small>{platformName(platform)}</small>}
        </label>
      })}
    </Dialog>}
  </>
})
