// SPDX-License-Identifier: MIT
import { useLayoutEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import type { WorkflowSelection } from 'common/automation/desktopWorkflow'
import type { ITarget } from 'common/types'
import { t } from 'common/util'
import Style from './AutomationPanel.module.scss'

interface Props {
  targets: ITarget[]
  name: (key: string) => string
  disabled: boolean
  selected: WorkflowSelection[]
  onChange: (items: WorkflowSelection[]) => void
}

interface Preview {
  id: string
  device: string
  attachment: number
  choice?: WorkflowSelection | null
}

function stop(pending: Set<string>, id: string) {
  if (!pending.delete(id)) return false
  void main.androidLab({ command: 'stop', id }).catch(() => {})
  return true
}

export const WorkflowPerformancePicker = observer(function WorkflowPerformancePicker({
  targets, name, disabled, selected, onChange,
}: Props) {
  const [rows, setRows] = useState<Preview[]>([])
  const pending = useRef(new Set<string>())
  const eligible = targets.flatMap(d => {
    const attachment = d.androidAttachment
    if (d.platform !== 'android' || d.state !== 'ready' || d.ambiguousIdentity || d.transientIdentity ||
        !attachment || attachment < 1 || !Number.isSafeInteger(attachment) ||
        targets.filter(other => other.key === d.key).length !== 1) return []
    return [{ device: d.key, attachment }]
  })
  const current = ({ device, attachment }: Pick<WorkflowSelection, 'device' | 'attachment'>) =>
    eligible.some(item => item.device === device && item.attachment === attachment)
  const choices = selected.filter(current)
  const visible = rows.filter(row => current(row) && (!disabled || row.choice !== undefined))

  // Drop a disconnected target immediately. A new attachment must never
  // trigger another read or inherit a check mark without explicit selection.
  useLayoutEffect(() => {
    if (choices.length !== selected.length) onChange(choices)
    if (visible.length !== rows.length) {
      for (const row of rows) if (!visible.includes(row)) stop(pending.current, row.id)
      setRows(visible)
    }
  })
  useLayoutEffect(() => () => pending.current.forEach(id => stop(pending.current, id)), [])

  async function read({ id, device, attachment }: Preview) {
    let choice: WorkflowSelection | null = null
    try {
      const { bundle, sample, target } = await main.androidLab({ command: 'read', id, key: device, attachment })
      if (bundle && target && sample.state === 'ok') choice = { device, attachment, bundle, target, start: sample.start }
    } catch {
      // An unavailable preview affects only this row, never the workflow.
    }
    if (!stop(pending.current, id)) return
    setRows(previous => previous.map(row => row.id === id ? { ...row, choice } : row))
  }

  function preview(cancel: boolean) {
    pending.current.forEach(id => stop(pending.current, id))
    onChange([])
    const next = cancel ? [] : eligible.map(item => ({ id: crypto.randomUUID(), ...item }))
    setRows(next)
    for (const row of next) {
      pending.current.add(row.id)
      void read(row)
    }
  }

  if (!targets.length) return null
  return <>
    <button type="button" data-action="flow-sample-apps" disabled={disabled || !eligible.length}
      title={t('flowSampleHint')} onClick={() => preview(false)}>
      {t('flowSampleApps')}
    </button>
    {!!visible.length && <fieldset className={Style.retry} style={{ flexBasis: '100%' }} disabled={disabled}>
      <small>{t('flowSampleHint')}</small>
      {visible.map(({ id, device, choice }) => {
        const checked = choices.some(item => item.device === device)
        return choice ? (
          <label key={id}>
            <input type="checkbox" data-flow-sample={device} checked={checked}
              onChange={() => onChange(checked ? choices.filter(item => item.device !== device) : [...choices, choice])} />
            <span>{name(device)} · {t('labForeground', { name: choice.bundle, pid: choice.target.pid })}</span>
          </label>
        ) : <small role="status" key={id}>{name(device)} · {t(choice === null ? 'labUnavailable' : 'labReading')}</small>
      })}
      {targets.filter(d => !eligible.some(item => item.device === d.key)).map((d, index) => (
        <small key={index}>{name(d.key)} · {t(d.platform === 'android' ? 'labConflict' : 'labUnsupported')}</small>
      ))}
      <button type="button" onClick={() => preview(true)}>{t('cancel')}</button>
    </fieldset>}
  </>
})
