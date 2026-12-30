// SPDX-License-Identifier: MIT
import { useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import { phonePlatforms } from 'common/automation/phone'
import { maxSteps, type Workflow } from 'common/automation/workflow'
import { parseProject, type ProjectIssue } from 'common/automation/workflowProject'
import { ControlEditor } from './WorkflowControls'
import Style from './AutomationPanel.module.scss'

export interface ProjectEditorProps {
  script: Workflow
  change: (script: Workflow) => void
  close: () => void
  initialControl?: string
}

export const ProjectEditor = observer(function ProjectEditor(props: ProjectEditorProps) {
  const [controls, setControls] = useState(!!props.initialControl)
  return (
    <>
      <div className={Style.bar}>
        <button type="button" data-action="flow-project-apps" aria-pressed={!controls} onClick={() => setControls(false)}>
          {t('flowProjectApps')}
        </button>
        <button type="button" data-action="flow-project-controls" aria-pressed={controls} onClick={() => setControls(true)}>
          {t('flowProjectControls')}
        </button>
      </div>
      <div hidden={controls}><AppEditor {...props} /></div>
      <div hidden={!controls}><ControlEditor {...props} /></div>
    </>
  )
})

const AppEditor = observer(function AppEditor({ script, change, close }: ProjectEditorProps) {
  const apps = script.project?.apps ?? {}
  const keys = Object.keys(apps)
  const [existing, setExisting] = useState(keys[0] ?? '')
  const [error, setError] = useState<'duplicate' | 'invalid'>()
  const remaining = maxSteps - script.steps.length
  const labels = {
    android: t('flowProjectAndroid'),
    harmony: t('flowProjectHarmony'),
    ios: t('flowProjectIos'),
  }
  const apply = (form: FormData) => {
    const app = existing || String(form.get('alias') ?? '').trim()
    if (!existing && Object.hasOwn(apps, app)) {
      setError('duplicate')
      return
    }
    const mapping = Object.fromEntries(phonePlatforms.flatMap(platform => {
      const id = String(form.get(platform) ?? '').trim()
      return id ? [[platform, id]] : []
    }))
    const mode = form.get('mode')
    const steps = script.steps.slice()
    if (mode === 'both' || mode === 'open_app') steps.push({ action: 'open_app', app })
    if (mode === 'both' || mode === 'assert_app') steps.push({ action: 'assert_app', app })
    try {
      const project = parseProject({ ...script.project, apps: { ...apps, [app]: mapping } })
      change({ ...script, project, steps })
      close()
    } catch {
      setError('invalid')
    }
  }
  return (
    <form
      className={Style.project}
      onChange={() => setError(undefined)}
      onSubmit={event => {
        event.preventDefault()
        apply(new window.FormData(event.currentTarget))
      }}
    >
      <p>{t('flowProjectHint')}</p>
      {!!keys.length && (
        <label>
          {t('flowProjectSelect')}
          <select data-flow="project-existing" value={existing} onChange={event => setExisting(event.currentTarget.value)}>
            {keys.map(key => <option key={key} value={key}>{key}</option>)}
            <option value="">{t('flowProjectNew')}</option>
          </select>
        </label>
      )}
      <div key={existing} className={Style.projectFields}>
        {!existing && (
          <label>
            {t('flowProjectKey')}
            <input name="alias" data-flow="project-key" maxLength={48} autoComplete="off" spellCheck={false} />
          </label>
        )}
        {phonePlatforms.map(platform => (
          <label key={platform}>
            {labels[platform]}
            <input
              name={platform}
              data-flow={'project-' + platform}
              defaultValue={apps[existing]?.[platform] ?? ''}
              maxLength={255}
              autoComplete="off"
              spellCheck={false}
            />
          </label>
        ))}
        <label>
          {t('flowProjectSteps')}
          <select name="mode" data-flow="project-mode" defaultValue={existing || remaining < 2 ? 'map' : 'both'}>
            <option value="map">{t('flowProjectMap')}</option>
            <option value="both" disabled={remaining < 2}>{t('flowProjectBoth')}</option>
            <option value="open_app" disabled={!remaining}>{t('flowOpen')}</option>
            <option value="assert_app" disabled={!remaining}>{t('flowTop')}</option>
          </select>
        </label>
      </div>
      {error && <p role="alert">{t(error === 'duplicate' ? 'flowProjectDuplicate' : 'flowProjectInvalid')}</p>}
      <div className={Style.bar}>
        <button type="submit" data-action="flow-project-apply" className={Style.primary}>
          {t('flowProjectApply')}
        </button>
        <button type="button" onClick={close}>{t('cancel')}</button>
      </div>
    </form>
  )
})

export const ProjectIssues = observer(function ProjectIssues({
  issues,
  name,
  stopped,
  environment,
}: {
  issues: ProjectIssue[]
  environment?: boolean
  name: (device: string) => string
  stopped?: boolean
}) {
  return (
    <div role="alert" className={Style.danger} data-flow={stopped ? 'project-preflight' : 'project-missing'}>
      {stopped && <strong>{t('flowProjectStopped')}</strong>}
      {issues.map(({ device, key, reason }, index) => (
        <div key={index}>
          {reason === 'missing-app'
            ? t(environment ? 'environmentAppMissing' : 'flowProjectMissing', { device: name(device), app: key })
            : t(reason === 'missing-assertion' ? 'flowMissingAssertion' : 'flowProjectUnsupported', { device: name(device) })}
        </div>
      ))}
    </div>
  )
})
