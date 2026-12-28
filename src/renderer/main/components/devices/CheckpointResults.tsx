// SPDX-License-Identifier: MIT
import { useState } from 'react'
import { observer } from 'mobx-react-lite'
import type { ITarget } from 'common/types'
import type { WorkflowCheckpoint } from 'common/automation/desktopWorkflow'
import { t } from 'common/util'
import { Results, type Column } from './CompareScreens'
import { CheckpointReview } from './CheckpointReview'
import Style from './AutomationPanel.module.scss'

// A checkpoint may outlive its device. Bare keys and network addresses belong to HDC.
function checkpointPlatform(key: string): ITarget['platform'] {
  if (key.startsWith('android:')) return 'android'
  if (key.startsWith('ios:')) return 'ios'
  return 'harmony'
}

export const CheckpointResults = observer(function CheckpointResults({ result, targets, discard }: {
  result: WorkflowCheckpoint
  targets: Pick<ITarget, 'key' | 'name' | 'platform'>[]
  discard: () => void
}) {
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState(() => result.frames.slice(0, 3).map(row => row.device))
  const frames = result.frames.filter(row => selected.includes(row.device))
  const sessions: Column['session'][] = frames.map(({ device }) => {
    const target = targets.find(item => item.key === device)
    const platform = target?.platform ?? checkpointPlatform(device)
    return { id: device, deviceKey: device, name: target?.name ?? device, platform }
  })
  return <section data-flow="checkpoint-result" className={Style.results}>
    <div className={Style.bar}>
      <strong>{t('checkpointSummary', { index: result.index,
        count: result.frames.filter(row => row.shot.status === 'captured').length, total: result.frames.length })}</strong>
      <button type="button" data-action="flow-compare" disabled={!frames.length}
        onClick={() => setOpen(true)}>{t('comparePages')}</button>
      <CheckpointReview checkpoint={result} names={result.frames.map(({ device }) =>
        targets.find(item => item.key === device)?.name ?? device)} />
      <button type="button" onClick={discard}>{t('checkpointDiscard')}</button>
    </div>
    {result.frames.length > 3 && <div className={Style.bar}>
      <span>{t('checkpointSelect')}</span>
      {result.frames.map(({ device }) => {
        const checked = selected.includes(device)
        return <label key={device}>
          <input type="checkbox" checked={checked} disabled={!checked && selected.length === 3}
            onChange={() => setSelected(checked ? selected.filter(key => key !== device) : [...selected, device])} />
          {targets.find(item => item.key === device)?.name ?? device}
        </label>
      })}
    </div>}
    {open && <Results selected={sessions} checkpoint={{ index: result.index, shots: frames.map(row => row.shot) }}
      close={discard} />}
  </section>
})
