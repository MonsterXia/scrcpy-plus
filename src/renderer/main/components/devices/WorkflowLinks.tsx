// SPDX-License-Identifier: MIT
import { useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import { phonePlatforms } from 'common/automation/phone'
import { desktopAccess, maxSteps, parseStep, variableNames, type WorkflowStep } from 'common/automation/workflow'
import { platformName } from 'common/automation/workflowLabels'
import { validLinkTemplate } from 'common/automation/workflowLink'
import type { ProjectEditorProps } from './WorkflowProject'
import Style from './AutomationPanel.module.scss'

export const LinkEditor = observer(function LinkEditor({ script, change, close }: ProjectEditorProps) {
  const apps = Object.entries(script.project?.apps ?? {})
  const previous = script.steps.filter(step => step.action === 'open_link')
  const [error, setError] = useState<string>()
  if (!apps.length) return <p>{t('flowLinkNeedsApp')}</p>
  // Keep an imported, unscoped link as a single step. Otherwise editing
  // one field would change the step count and the platforms that can run it.
  const scopes = previous.some(step => !step.platform) ? [undefined] : phonePlatforms
  function apply(form: FormData) {
    const links: WorkflowStep[] = []
    for (const platform of scopes) {
      const field = (key: string) => String(form.get((platform ?? 'all') + '-' + key) ?? '')
      const app = field('app'), url = field('url'), marker = field('marker')
      if (!app && !url && !marker) continue
      const original = previous.find(step => step.platform === platform)
      try {
        if (!apps.some(([key, ids]) => key === app && (!platform || ids[platform])) || !validLinkTemplate(url))
          throw Error()
        links.push(parseStep({
          ...original, action: 'open_link', app, url, marker, ...(platform && { platform }),
        }, desktopAccess))
      } catch {
        return setError(platform ?? 'all')
      }
    }
    const steps = [...links, ...script.steps.filter(step => step.action !== 'open_link')]
    if (steps.length > maxSteps) return setError('limit')
    if (variableNames(steps).length > maxSteps) return setError('variables')
    if (links.length || previous.length) change({ ...script, steps })
    close()
  }
  return (
    <form className={Style.project} onChange={() => setError(undefined)}
      onSubmit={event => { event.preventDefault(); apply(new window.FormData(event.currentTarget)) }}>
      <p>{t('flowLinkHint')}</p>
      <p>{t('flowLinkTemplateHint')}</p>
      <div className={Style.controlFields}>
        {scopes.map(platform => {
          const scope = platform ?? 'all'
          const current = previous.find(step => step.platform === platform)
          const choices = apps.filter(([, ids]) => !platform || ids[platform])
          return <fieldset key={scope}>
            <legend>{platform ? platformName(platform) : t('flowAllPlatforms')}</legend>
            <label>{t('flowProjectSelect')}
              <select name={scope + '-app'} data-flow={'link-' + scope + '-app'} defaultValue={current?.app ?? ''}>
                <option value="">{t('flowLinkNone')}</option>
                {choices.map(([alias, ids]) => <option key={alias} value={alias}>
                  {platform ? alias + ' · ' + ids[platform] : alias}
                </option>)}
              </select>
            </label>
            <label>{t('flowLinkTemplate')}
              <input name={scope + '-url'} data-flow={'link-' + scope + '-url'} defaultValue={current?.url ?? ''}
                autoComplete="off" spellCheck={false} maxLength={4096} />
            </label>
            <label>{t('appLinkMarker')}
              <input name={scope + '-marker'} data-flow={'link-' + scope + '-marker'} defaultValue={current?.marker ?? ''}
                autoComplete="off" spellCheck={false} maxLength={256} />
            </label>
            {error === scope && <p role="alert">{t('flowLinkInvalid')}</p>}
          </fieldset>
        })}
      </div>
      {error === 'limit' && <p role="alert">{t('flowLimit')}</p>}
      {error === 'variables' && <p role="alert">{t('flowLinkVariableLimit')}</p>}
      <div className={Style.bar}>
        <button type="submit" data-action="flow-links-apply" className={Style.primary}>{t('flowProjectApply')}</button>
        <button type="button" onClick={close}>{t('cancel')}</button>
      </div>
    </form>
  )
})
