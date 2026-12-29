// SPDX-License-Identifier: MIT
import { useState } from 'react'
import { observer } from 'mobx-react-lite'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import ConfirmDialog from 'share/renderer/dialog/ConfirmDialog'
import { t } from 'common/util'
import { phonePlatforms, type PhonePlatform } from 'common/automation/phone'
import { platformName } from 'common/automation/workflowLabels'
import {
  maxPageEntries, parseProject, type EntryPage, type EntryRule, type WorkflowProject,
} from 'common/automation/workflowProject'
import Style from './LayoutComparison.module.scss'

export function requirement(rule: EntryRule, platform: PhonePlatform) {
  if (!rule.platforms.includes(platform)) return 'skip'
  return rule.exceptions?.includes(platform) ? 'optional' : 'required'
}

function withRequirement(rule: EntryRule, platform: PhonePlatform, value: string): EntryRule {
  const applies = (p: PhonePlatform) => p === platform ? value : requirement(rule, p)
  const exceptions = phonePlatforms.filter(p => applies(p) === 'optional')
  return {
    platforms: phonePlatforms.filter(p => applies(p) !== 'skip'),
    ...(exceptions.length && { exceptions }),
  }
}

export const EntryEditor = observer(function EntryEditor({ project, existing, apply, cancel }: {
  project: WorkflowProject
  existing: string
  apply: (value: WorkflowProject, key: string) => void
  cancel: () => void
}) {
  const keys = Object.keys(project.controls ?? {})
  const [name, setName] = useState(existing)
  const [page, update] = useState<EntryPage>(project.entries?.[existing] ?? {
    app: Object.keys(project.apps)[0], anchor: keys[0], controls: {},
  })
  const [invalid, setInvalid] = useState(false)
  const [removing, setRemoving] = useState(false)
  const { controls } = page
  const rules = Object.entries(controls)

  function save(remove = false) {
    const entries = { ...project.entries }
    const key = name.trim()
    if (!existing && Object.hasOwn(entries, key)) return setInvalid(true)
    // Reparse the entire project, including the referenced aliases. No
    // transient empty platform list can enter the library or a share file.
    try {
      if (remove) delete entries[existing]
      const next: WorkflowProject = { ...project, entries: remove ? entries : { ...entries, [key]: page } }
      if (remove && !Object.keys(entries).length) delete next.entries
      apply(parseProject(next), remove ? Object.keys(entries)[0] : key)
    } catch { setInvalid(true) }
  }

  function setRule(key: string, rule?: EntryRule) {
    const next = { ...controls }
    if (rule) next[key] = rule
    else delete next[key]
    update({ ...page, controls: next })
    setInvalid(false)
  }

  return <Dialog size="wide" title={t('entriesTitle')} onDismiss={cancel} contentClassName={Style.content}
    footer={<DialogFooter>
      <button type="button" data-entry-save="" data-tone="primary" onClick={() => save()}>
        {t('flowProjectApply')}
      </button>
      <button type="button" onClick={cancel}>{t('cancel')}</button>
    </DialogFooter>}>
    <>
      <p>{t('entriesSetup')}</p>
      <div className={Style.fields} onChange={() => setInvalid(false)}>
        <label>{t('entriesKey')}
          <input data-entry-key="" value={name} readOnly={!!existing} autoComplete="off" spellCheck={false}
            maxLength={64} onChange={e => setName(e.currentTarget.value)} />
        </label>
        <label>{t('flowProjectSelect')}
          <select data-entry-app="" value={page.app} onChange={e => update({ ...page, app: e.currentTarget.value })}>
            {Object.keys(project.apps).map(key => <option key={key}>{key}</option>)}
          </select>
        </label>
        <label>{t('layoutCompareAnchor')}
          <select data-entry-anchor="" value={page.anchor} onChange={e => update({ ...page, anchor: e.currentTarget.value })}>
            {keys.map(key => <option key={key} disabled={Object.hasOwn(controls, key)}>{key}</option>)}
          </select>
        </label>
        <label>{t('entriesAdd')}
          <select data-entry-add="" value="" disabled={rules.length >= maxPageEntries}
            onChange={e => setRule(e.currentTarget.value, { platforms: [...phonePlatforms] })}>
            <option disabled value="">{t('entriesPick')}</option>
            {keys.filter(key => key !== page.anchor && !Object.hasOwn(controls, key))
              .map(key => <option key={key}>{key}</option>)}
          </select>
        </label>
      </div>
      {rules.map(([key, rule]) => <section key={key} data-entry-rule={key} className={Style.rule}>
        <div className={Style.heading}>
          <h3>{key}</h3>
          <button type="button" onClick={() => setRule(key)}>{t('entriesRemove', { control: key })}</button>
        </div>
        <div className={Style.fields}>
          {phonePlatforms.map(platform => <label key={platform}>{platformName(platform)}
            <select data-entry-platform={platform} aria-label={t('entriesRules', { control: key, platform: platformName(platform) })}
              value={requirement(rule, platform)}
              onChange={e => setRule(key, withRequirement(rule, platform, e.currentTarget.value))}>
              <option value="required">{t('entriesRequired')}</option>
              <option value="optional">{t('entriesOptional')}</option>
              <option value="skip">{t('entriesSkip')}</option>
            </select>
          </label>)}
        </div>
      </section>)}
      <p>{t('entriesEditNote')}</p>
      {existing && <button type="button" data-entry-delete="" aria-haspopup="dialog"
        onClick={() => setRemoving(true)}>{t('entriesDelete')}</button>}
    </>
    {invalid && <p role="alert">{t('entriesInvalid')}</p>}
    {removing && <ConfirmDialog visible title={t('entriesDelete')} confirmLabel={t('entriesDelete')}
      message={t('entriesDeleteConfirm', { page: existing })}
      onCancel={() => setRemoving(false)} onConfirm={() => { setRemoving(false); save(true) }} />}
  </Dialog>
})
