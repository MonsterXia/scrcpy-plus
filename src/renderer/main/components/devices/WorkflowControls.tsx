// SPDX-License-Identifier: MIT
import { useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import type { ITarget } from 'common/types'
import { appliesTo, phonePlatforms } from 'common/automation/phone'
import { maxSteps, type Workflow } from 'common/automation/workflow'
import { mappedControl, parseProject, type ControlSelector } from 'common/automation/workflowProject'
import type { ProjectEditorProps } from './WorkflowProject'
import Style from './AutomationPanel.module.scss'

export const ControlEditor = observer(function ControlEditor({ script, change, close, initialControl }: ProjectEditorProps) {
  const controls = script.project?.controls ?? {}
  const keys = Object.keys(controls)
  const missing = initialControl && !Object.hasOwn(controls, initialControl) ? initialControl : ''
  const [existing, setExisting] = useState(missing ? '' : initialControl ?? keys[0] ?? '')
  const [error, setError] = useState<'duplicate' | 'invalid'>()
  const full = script.steps.length >= maxSteps
  const platforms = { android: t('mcpAndroid'), harmony: t('mcpHarmony'), ios: 'iOS' }

  const apply = (form: FormData) => {
    const control = existing || String(form.get('alias') ?? '').trim()
    if (!existing && Object.hasOwn(controls, control)) {
      setError('duplicate')
      return
    }
    const mapping = Object.fromEntries(phonePlatforms.flatMap(platform => {
      const label = form.get(platform + '-label')
      const role = form.get(platform + '-role')
      const resourceId = form.get(platform + '-id')
      if (!label && !role && !resourceId) return []
      return [[platform, { ...(label && { label }), ...(role && { role }), ...(resourceId && { resourceId }) }]]
    }))
    const steps = script.steps.slice()
    if (form.get('mode') === 'tap' && !full) steps.push({ action: 'tap', control })
    try {
      const project = parseProject({ apps: {}, ...script.project, controls: { ...controls, [control]: mapping } })
      change({ ...script, project, steps })
      close()
    } catch {
      setError('invalid')
    }
  }

  return (
    <form className={Style.project} onChange={() => setError(undefined)}
      onSubmit={event => {
        event.preventDefault()
        apply(new window.FormData(event.currentTarget))
      }}>
      <p>{t('flowControlHint')}</p>
      <div className={Style.projectFields}>
        {!!keys.length && (
          <label>
            {t('flowControlSelect')}
            <select data-flow="control-existing" value={existing} onChange={e => setExisting(e.currentTarget.value)}>
              {keys.map(key => <option key={key} value={key}>{key}</option>)}
              <option value="">{t('flowControlNew')}</option>
            </select>
          </label>
        )}
        {!existing && (
          <label>
            {t('flowControlKey')}
            <input name="alias" data-flow="control-key" defaultValue={missing} maxLength={48}
              autoComplete="off" spellCheck={false} />
          </label>
        )}
        <label>
          {t('flowProjectSteps')}
          <select key={existing} name="mode" data-flow="control-mode" defaultValue={existing || missing || full ? 'map' : 'tap'}>
            <option value="map">{t('flowProjectMap')}</option>
            <option value="tap" disabled={full}>{t('flowTap')}</option>
          </select>
        </label>
      </div>
      <div className={Style.controlFields} key={existing}>
        {phonePlatforms.map(platform => {
          const selector = mappedControl(script.project, existing, platform)
          const target = selector && !('resourceId' in selector) ? selector : undefined
          return (
            <fieldset key={platform}>
              <legend>{platforms[platform]}</legend>
              {(['label', 'role'] as const).map(field => (
                <label key={field}>
                  {t(field === 'label' ? 'flowByLabel' : 'draftRole')}
                  <textarea rows={1} maxLength={120} autoComplete="off" spellCheck={false}
                    data-flow={'control-' + platform + '-' + field} name={platform + '-' + field}
                    defaultValue={target?.[field] ?? ''} />
                </label>
              ))}
              {platform === 'android' && (
                <label>
                  {t('flowResourceId')}
                  <input name="android-id" data-flow="control-android-id" maxLength={255}
                    defaultValue={selector && 'resourceId' in selector ? selector.resourceId : ''}
                    autoComplete="off" spellCheck={false} />
                </label>
              )}
            </fieldset>
          )
        })}
      </div>
      {error && <p role="alert">{t(error === 'duplicate' ? 'flowControlDuplicate' : 'flowControlInvalid')}</p>}
      <div className={Style.bar}>
        <button type="submit" data-action="flow-control-apply" className={Style.primary}>
          {t('flowProjectApply')}
        </button>
        <button type="button" onClick={close}>{t('cancel')}</button>
      </div>
    </form>
  )
})

function description(selector: ControlSelector) {
  if ('resourceId' in selector) return t('flowControlResourceValue', { id: selector.resourceId })
  return [
    selector.label && t('flowControlLabelValue', { label: selector.label }),
    selector.role && t('flowControlRoleValue', { role: selector.role }),
  ].filter(Boolean).join(' · ')
}

export const ControlPreview = observer(function ControlPreview({ script, targets, name }: {
  script: Workflow
  targets: ITarget[]
  name: (device: string) => string
}) {
  const rows = targets.flatMap(({ key, platform }) => script.steps.flatMap((step, index) => {
    if (!('control' in step) || !appliesTo(step, platform)) return []
    const { control } = step
    return [{ key, number: index + 1, control, selector: mappedControl(script.project, control, platform) }]
  }))
  if (!rows.length) return null
  return (
    <section data-flow="control-preview">
      <h3>{t('flowControlPreview')}</h3>
      <p>{t('flowControlPreviewHint')}</p>
      <div className={Style.controlRows}>
        {rows.map(({ key, number, control, selector }) => (
          <div key={key + '/' + number} data-control-device={key} data-control-step={number} data-missing={!selector}>
            <span>{name(key)}</span>
            <strong>{t('flowControlStep', { number, control })}</strong>
            {selector ? <span>{description(selector)}</span> : <span className={Style.danger}>{t('flowControlMissing')}</span>}
          </div>
        ))}
      </div>
    </section>
  )
})
