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

export const CheckpointResults = observer(function CheckpointResults({ result, navigation, targets, discard }: {
  result: WorkflowCheckpoint
  navigation?: { groups: WorkflowCheckpoint[]; choose: (index: number) => void }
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
  const summary = (group: WorkflowCheckpoint) => t('checkpointSummary', { index: group.index,
    count: group.frames.filter(row => row.shot.status === 'captured').length, total: group.frames.length })
  const groups = navigation?.groups ?? [result]
  const picker = navigation && groups.length > 1 && <label>
    {t('checkpointView')}
    <select data-flow="checkpoint-group" value={result.index} onChange={e => navigation.choose(Number(e.target.value))}>
      {groups.map(group => <option key={group.index} value={group.index}>{summary(group)}</option>)}
    </select>
  </label>
  return <section data-flow="checkpoint-result" data-checkpoint-index={result.index} className={Style.results}>
    <div className={Style.bar}>
      {picker || <strong>{summary(result)}</strong>}
      <button type="button" data-action="flow-compare" disabled={!frames.length}
        onClick={() => setOpen(true)}>{t('comparePages')}</button>
      {groups.map(group => <CheckpointReview key={group.index} checkpoint={group} active={group === result}
        names={group.frames.map(({ device }) => targets.find(item => item.key === device)?.name ?? device)} />)}
      <button type="button" data-action="checkpoint-discard" onClick={discard}>{t('checkpointDiscard')}</button>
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
    {open && <Results selected={sessions} checkpoint={{ index: result.index, shots: frames.map(row => row.shot), picker }}
      close={() => { setOpen(false); discard() }} />}
  </section>
})
