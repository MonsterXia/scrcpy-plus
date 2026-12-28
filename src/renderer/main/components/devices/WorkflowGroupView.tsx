// SPDX-License-Identifier: MIT
import { observer } from 'mobx-react-lite'
import type { MirrorGroup } from 'common/mirrorGroup'
import { t } from 'common/util'
import Style from './WorkflowGroupView.module.scss'

interface Props {
  groups: MirrorGroup[]
  selected?: number
  loading: boolean
  disabled: boolean
  problem?: 'read' | 'write' | 'missing' | 'changed'
  members: {
    key: string
    name: string
    status: 'ready' | 'missing' | 'confirm' | 'ambiguous'
    selected: boolean
  }[]
  choose: (group?: MirrorGroup) => void
}

const problems = {
  read: () => t('flowGroupReadFailed'),
  write: () => t('flowGroupLinkFailed'),
  missing: () => t('flowGroupMissing'),
  changed: () => t('flowGroupChanged'),
}
const states = {
  ready: () => t('flowGroupMatched'),
  missing: () => t('groupMissing'),
  confirm: () => t('flowGroupConfirm'),
  ambiguous: () => t('groupAmbiguous'),
}

export const WorkflowGroupView = observer(function WorkflowGroupView({
  groups, selected, loading, disabled, problem, members, choose,
}: Props) {
  if (!groups.length && selected === undefined && !problem && !members.length) return null
  return <div className={Style.group}>
    <div className={Style.picker}>
      <label>
        {t('groupTitle')}
        <select data-flow="project-group" value={selected ?? ''}
          disabled={disabled || loading || (!groups.length && selected === undefined)}
          title={selected === undefined ? undefined : groups[selected]?.name}
          onChange={event => {
            const value = event.currentTarget.value
            choose(value === '' ? undefined : groups[Number(value)])
          }}>
          <option value="">{t('flowGroupManual')}</option>
          {selected === -1 && <option value="-1" disabled>{t('flowGroupUnavailable')}</option>}
          {groups.map((group, index) => <option key={group.name} value={index}>{group.name}</option>)}
        </select>
      </label>
      {loading ? <p role="status">{t('workspaceLoading')}</p> :
        !!groups.length && <p>{t('flowGroupHint')}</p>}
    </div>
    {problem && <p role="alert" data-flow="project-group-problem" data-problem={problem}>
      {problems[problem]()}
    </p>}
    {!!members.length && <ol className={Style.members}>
      {members.map(({ key, name, status, selected }, index) => (
        <li key={key} data-flow="project-group-member" data-member-state={status} data-selected={selected}>
          <span>{index + 1}. {name}</span>
          <span>{states[status]()}</span>
          <span>{t(selected ? 'flowGroupSelected' : 'flowGroupUnselected')}</span>
        </li>
      ))}
    </ol>}
  </div>
})
