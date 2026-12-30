// SPDX-License-Identifier: MIT
import { useEffect, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import { phonePlatforms } from 'common/automation/phone'
import { platformName } from 'common/automation/workflowLabels'
import { parseEnvironment, resolveEnvironment, type ProjectEnvironment } from 'common/automation/projectEnvironment'
import { variableNames, type Workflow } from 'common/automation/workflow'
import { linkMirrorGroup, readGroups, type MirrorGroup } from 'common/mirrorGroup'
import { parseDataset, datasetMatches, type ProjectDataset } from 'common/automation/projectDataset'
import { EnvironmentDataset } from './EnvironmentDataset'
import type { WorkflowSuite } from 'common/automation/workflowSuite'
import type { useWorkflowGroup } from './useWorkflowGroup'
import type { DatasetAssignment } from './WorkflowVariables'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import Style from './AutomationPanel.module.scss'

interface Props {
  source: Workflow
  current: Workflow
  active?: ProjectEnvironment
  group: ReturnType<typeof useWorkflowGroup>
  name: (key: string) => string
  apply: (script: Workflow, environment?: ProjectEnvironment, preset?: DatasetAssignment) => void
  close: () => void
}
interface Preview {
  script: Workflow
  profile?: ProjectEnvironment
  plan?: ReturnType<Props['group']['previewGroup']>
  dataset?: ProjectDataset
}
const states = {
  ready: () => t('flowGroupMatched'), missing: () => t('groupMissing'),
  ambiguous: () => t('groupAmbiguous'), confirm: () => t('flowGroupConfirm'),
}
function resources(script: Workflow) {
  return [
    ...Object.values(script.project?.controls ?? {}).flatMap(({ android }) =>
      android && 'resourceId' in android ? [android.resourceId] : []),
    ...script.steps.flatMap(step => 'resourceId' in step ? [step.resourceId] : []),
  ]
}

export const WorkflowEnvironments = observer(function WorkflowEnvironments({ source, current, active, group, name, apply, close }: Props) {
  const [profiles, setProfiles] = useState<ProjectEnvironment[]>([])
  const [suites, setSuites] = useState<WorkflowSuite[]>([])
  const [choice, setChoice] = useState(active?.id ?? 'new')
  const [pending, setPending] = useState(true)
  const [error, setError] = useState<'invalid' | 'save' | 'load' | 'resource' | 'conflict' | 'data' | 'group'>()
  const [groups, setGroups] = useState<MirrorGroup[]>([])
  const [datasets, setDatasets] = useState<ProjectDataset[]>([])
  const [chosen, setChosen] = useState<number | null>()
  const [assignment, setAssignment] = useState<ProjectDataset | null>()
  const names = variableNames(source.steps)
  const privateNames = variableNames(source.steps.filter(step => step.action === 'open_link'))
  const [preview, setPreview] = useState<Preview>()
  const previous = profiles.find(profile => profile.id === choice)
  const groupIndex = chosen === null ? undefined :
    chosen ?? (previous?.groupId ? groups.findIndex(item => item.id === previous.groupId) : undefined)
  const linked = groupIndex === undefined ? undefined : groups[groupIndex]
  const dataset = assignment === undefined ? datasets.find(item => item.id === previous?.datasetId) : assignment ?? undefined
  const missing = !!(previous?.datasetId && assignment === undefined && !dataset)
  const changed = preview?.plan && JSON.stringify(group.previewGroup(linked, name).members) !== JSON.stringify(preview.plan.members)
  const aliases = Object.keys(source.project!.apps)
  useEffect(() => {
    let live = true
    void Promise.all([main.phoneWorkflow({ command: 'environment-list' }), main.getMainStore('mirrorGroups'),
      main.phoneWorkflow({ command: 'suite-list' })])
      .then(([{ environments, datasets }, raw, catalog]) => {
      if (!live) return
      setSuites(catalog.suites ?? [])
      setGroups(readGroups(raw))
      setDatasets(datasets ?? [])
      if (!environments || (active && !environments.some(item => item.id === active.id))) setError('load')
      else setProfiles(environments)
    }, () => { if (live) setError('load') }).finally(() => { if (live) setPending(false) })
    return () => { live = false }
  }, [])
  function review(form: FormData) {
    setError(undefined)
    if (choice === 'base') return setPreview({ script: source })
    if (groupIndex === -1) return setError('group')
    let selected: ProjectDataset | undefined
    try {
      if (missing) return setError('data')
      if (dataset) {
        selected = parseDataset(dataset)
        if (!datasetMatches(selected, names) || privateNames.some(key => !selected?.sensitive.includes(key)))
          return setError('data')
      }
    } catch {
      return setError('data')
    }
    const apps = { ...previous?.apps }
    aliases.forEach((alias, i) => {
      apps[alias] = Object.fromEntries(phonePlatforms.flatMap(platform => {
        const value = String(form.getAll(platform)[i] ?? '').trim()
        return value ? [[platform, value]] : []
      }))
    })
    let profile: ProjectEnvironment
    try {
      profile = parseEnvironment({
        id: previous?.id ?? crypto.randomUUID(), name: form.get('name'), apps,
        ...(form.get('suite') && { suiteId: form.get('suite') }),
        ...(linked && { groupId: linked.id ?? crypto.randomUUID() }),
        ...(selected && { datasetId: selected.id }),
      })
      if (profiles.some(item => item.id !== profile.id && item.name === profile.name)) return setError('conflict')
    } catch {
      return setError('invalid')
    }
    try {
      setPreview({ script: resolveEnvironment(source, profile), profile, plan: group.previewGroup(linked, name), dataset: selected })
    } catch {
      setError('resource')
    }
  }
  async function confirm({ script, profile, plan, dataset }: Preview) {
    if (!profile || !plan) return apply(script)
    if (changed) return
    setPending(true)
    try {
      let verified = groups
      if (linked && profile.groupId) {
        try {
          const raw = await main.getMainStore('mirrorGroups')
          const next = linkMirrorGroup(raw, linked, profile.groupId)
          if (next !== raw) await main.setMainStore('mirrorGroups', next)
          verified = readGroups(next)
          setGroups(verified)
        } catch {
          return setError('group')
        }
      }
      const result = await main.phoneWorkflow({
        command: 'environment-save', environment: profile, previous,
        ...(dataset && !datasets.some(item => item.id === dataset.id) && { dataset }),
      })
      if (!result.environments) setError(result.error === 'BUSY' ? 'conflict' : 'save')
      else {
        group.applyGroup(plan, verified, profile.groupId)
        apply(script, profile, dataset && { dataset, members: plan.members })
      }
    } catch {
      setError('save')
    } finally {
      setPending(false)
    }
  }
  const errors = {
    invalid: () => t('environmentInvalid'),
    save: () => t('flowSaveError'),
    load: () => t('flowUnavailable'),
    resource: () => t('environmentResourceError'),
    conflict: () => t('environmentConflict'),
    group: () => t('environmentGroupChanged'),
    data: () => t('environmentDatasetInvalid'),
  }
  const before = resources(current)
  return (
    <Dialog title={t('environmentTitle')} size="wide" onDismiss={pending ? undefined : close} footer={
      <DialogFooter>
        {preview ? (
          <button type="button" data-action="environment-apply" data-tone="primary" disabled={pending || !!changed}
            onClick={() => void confirm(preview)}>{t('environmentApply')}</button>
        ) : (
          <button type="submit" form="environment-editor" data-action="environment-preview" data-tone="primary"
            disabled={pending || error === 'load'}>{t('environmentPreview')}</button>
        )}
        {preview && <button type="button" disabled={pending}
          onClick={() => { setPreview(undefined); setError(undefined) }}>{t('environmentBack')}</button>}
        <button type="button" disabled={pending} onClick={close}>{t('cancel')}</button>
      </DialogFooter>
    }>
      <div hidden={!!preview}>
        <form id="environment-editor" className={Style.project} autoComplete="off" onSubmit={event => {
          event.preventDefault()
          review(new window.FormData(event.currentTarget))
        }}>
          <p>{t('environmentHint')}</p>
          <label>{t('environmentTitle')}
            <select data-flow="environment" value={choice} disabled={pending || error === 'load'}
              onChange={event => {
                setChoice(event.currentTarget.value)
                setError(undefined)
                setChosen(undefined)
                setAssignment(undefined)
              }}>
              <option value="base">{t('environmentBase')}</option>
              {profiles.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              <option value="new">{t('environmentNew')}</option>
            </select>
          </label>
          {(!pending || preview) && choice !== 'base' && <div key={choice} className={Style.environment}>
            <label>{t('environmentName')}
              <input name="name" data-flow="environment-name" maxLength={64} defaultValue={previous?.name ?? ''} />
            </label>
            {aliases.map(alias => (
              <section key={alias} data-app={alias}>
                <strong>{alias}</strong>
                <div className={Style.projectFields}>
                  {phonePlatforms.map(platform => (
                    <label key={platform}>{platformName(platform)}
                      <input name={platform} spellCheck={false} maxLength={255}
                        defaultValue={(previous ?? source.project!).apps[alias]?.[platform] ?? ''} />
                    </label>
                  ))}
                </div>
              </section>
            ))}
            <label>{t('suiteDefault')}
              <select name="suite" data-flow="environment-suite" defaultValue={previous?.suiteId ?? ''}>
                <option value="">{t('suiteNone')}</option>
                {previous?.suiteId && !suites.some(s => s.id === previous.suiteId) &&
                  <option value={previous.suiteId} disabled>{t('suiteMissing')}</option>}
                {suites.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <label>{t('groupTitle')}
              <select data-flow="environment-group" value={groupIndex ?? ''}
                onChange={event => setChosen(event.currentTarget.value === '' ? null : Number(event.currentTarget.value))}>
                <option value="">{t('flowGroupManual')}</option>
                {groupIndex === -1 && <option value="-1" disabled>{t('flowGroupUnavailable')}</option>}
                {groups.map((item, index) => <option key={item.name} value={index}>{item.name}</option>)}
              </select>
            </label>
            {groupIndex === -1 && <p role="alert">{t('environmentGroupChanged')}</p>}
            {missing && <p role="alert">{t('environmentDatasetMissing')}
              <button type="button" onClick={() => setAssignment(null)}>{t('datasetNone')}</button>
            </p>}
            {!!privateNames.length && <p>{t('flowLinkSecrets', { names: privateNames.join(', ') })}</p>}
            <EnvironmentDataset names={names} temporary={privateNames} datasets={datasets} value={dataset}
              change={next => setAssignment(next ?? null)} />
          </div>}
        </form>
      </div>
      {preview && <div className={Style.environment} data-flow="environment-diff">
        <strong>{active?.name ?? t('environmentBase')} → {preview.profile?.name ?? t('environmentBase')}</strong>
        <p>{t('suiteDefault')} · {suites.find(s => s.id === preview.profile?.suiteId)?.name ?? t('suiteNone')}</p>
        {aliases.map(alias => <section key={alias}>
          <strong>{alias}</strong>
          {phonePlatforms.map(platform => {
            const from = current.project!.apps[alias][platform]
            const to = preview.script.project!.apps[alias][platform]
            return <p key={platform} data-changed={from !== to}>{platformName(platform)} · {from ?? '—'} → {to ?? t('environmentMissing')}</p>
          })}
        </section>)}
        {resources(preview.script).map((value, i) => (
          <div key={i} data-changed={before[i] !== value}>{before[i]} → {value}</div>
        ))}
        {preview.plan && <section>
          <strong>{linked?.name ?? t('flowGroupManual')} · {preview.dataset?.name ?? t('datasetNone')}</strong>
          {!!names.length && <p>{t('flowVariables')} · {names.join(', ')}</p>}
          {!!preview.dataset?.sensitive.length && <p>{t('environmentTemporary')} · {preview.dataset.sensitive.join(', ')}</p>}
          {preview.plan.members.map((member, i) => <p key={member.key}>
            {member.name} · {states[member.status]()} · {t(member.selected ? 'flowGroupSelected' : 'flowGroupUnselected')}
            {preview.dataset && ' → ' + (preview.dataset.rows[i]?.name ?? t('environmentMissing'))}
          </p>)}
          {preview.dataset && <p>{t('environmentAssignmentHint')}</p>}
          {changed && <p role="alert">{t('flowGroupChanged')}</p>}
        </section>}
        <p>{t('environmentPackageHint')}</p>
      </div>}
      {error && <p role="alert">{errors[error]()}</p>}
    </Dialog>
  )
})
