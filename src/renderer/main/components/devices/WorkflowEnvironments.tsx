// SPDX-License-Identifier: MIT
import { useEffect, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import { phonePlatforms } from 'common/automation/phone'
import { platformName } from 'common/automation/workflowLabels'
import { parseEnvironment, resolveEnvironment, type ProjectEnvironment } from 'common/automation/projectEnvironment'
import type { Workflow } from 'common/automation/workflow'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import Style from './AutomationPanel.module.scss'

interface Props {
  source: Workflow
  current: Workflow
  active?: ProjectEnvironment
  apply: (script: Workflow, environment?: ProjectEnvironment) => void
  close: () => void
}
interface Preview {
  script: Workflow
  profile?: ProjectEnvironment
}
function resources(script: Workflow) {
  return [
    ...Object.values(script.project?.controls ?? {}).flatMap(({ android }) =>
      android && 'resourceId' in android ? [android.resourceId] : []),
    ...script.steps.flatMap(step => 'resourceId' in step ? [step.resourceId] : []),
  ]
}

export const WorkflowEnvironments = observer(function WorkflowEnvironments({ source, current, active, apply, close }: Props) {
  const [profiles, setProfiles] = useState<ProjectEnvironment[]>([])
  const [choice, setChoice] = useState(active?.id ?? 'new')
  const [pending, setPending] = useState(true)
  const [error, setError] = useState<'invalid' | 'save' | 'load' | 'resource' | 'conflict'>()
  const [preview, setPreview] = useState<Preview>()
  const previous = profiles.find(profile => profile.id === choice)
  const aliases = Object.keys(source.project!.apps)
  useEffect(() => {
    let live = true
    void main.phoneWorkflow({ command: 'environment-list' }).then(({ environments }) => {
      if (!live) return
      if (!environments || (active && !environments.some(item => item.id === active.id))) setError('load')
      else setProfiles(environments)
    }, () => { if (live) setError('load') }).finally(() => { if (live) setPending(false) })
    return () => { live = false }
  }, [])
  function review(form: FormData) {
    setError(undefined)
    if (choice === 'base') return setPreview({ script: source })
    const apps = { ...previous?.apps }
    aliases.forEach((alias, i) => {
      apps[alias] = Object.fromEntries(phonePlatforms.flatMap(platform => {
        const value = String(form.getAll(platform)[i] ?? '').trim()
        return value ? [[platform, value]] : []
      }))
    })
    let profile: ProjectEnvironment
    try {
      profile = parseEnvironment({ id: previous?.id ?? crypto.randomUUID(), name: form.get('name'), apps })
      if (profiles.some(item => item.id !== profile.id && item.name === profile.name)) return setError('conflict')
    } catch {
      return setError('invalid')
    }
    try {
      setPreview({ script: resolveEnvironment(source, profile), profile })
    } catch {
      setError('resource')
    }
  }
  async function confirm({ script, profile }: Preview) {
    if (!profile) return apply(script)
    setPending(true)
    try {
      const result = await main.phoneWorkflow({ command: 'environment-save', environment: profile, previous })
      if (!result.environments) setError(result.error === 'BUSY' ? 'conflict' : 'save')
      else apply(script, profile)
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
  }
  const before = resources(current)
  return (
    <Dialog title={t('environmentTitle')} size="wide" onDismiss={pending ? undefined : close} footer={
      <DialogFooter>
        {preview ? (
          <button type="button" data-action="environment-apply" data-tone="primary" disabled={pending}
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
              onChange={event => { setChoice(event.currentTarget.value); setError(undefined) }}>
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
          </div>}
        </form>
      </div>
      {preview && <div className={Style.environment} data-flow="environment-diff">
        <strong>{active?.name ?? t('environmentBase')} → {preview.profile?.name ?? t('environmentBase')}</strong>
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
        <p>{t('environmentPackageHint')}</p>
      </div>}
      {error && <p role="alert">{errors[error]()}</p>}
    </Dialog>
  )
})
