// SPDX-License-Identifier: MIT
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import { appliesTo, type PhonePlatform } from 'common/automation/phone'
import { platformName } from 'common/automation/workflowLabels'
import { sameItem, type EnvironmentCatalog, type EnvironmentReview, type SuiteChoice } from 'common/automation/environmentSuite'
import type { SuiteCase } from './runWorkflowSuite'
import type { SuiteVisual } from './suiteComparison'
import Style from './WorkflowSuite.module.scss'

export function scopeChoices(catalog: EnvironmentCatalog, selected: SuiteCase[], platforms: PhonePlatform[], choices: SuiteChoice[]) {
  return catalog.cases.flatMap(({ item, script }) => {
    if (!selected.some(row => sameItem(row.item, item))) return []
    return platforms.flatMap((platform): SuiteChoice[] => {
      const prior = choices.filter(choice => sameItem(choice.item, item) && choice.platform === platform)
      if (prior.length) return prior
      let index = script.steps.length
      while (index && !appliesTo(script.steps[index - 1], platform)) --index
      return index ? [{ item, platform, index }] : []
    })
  })
}

export const SelectBaselines = observer(function SelectBaselines({ catalog, choices, change }: {
  catalog: EnvironmentCatalog
  choices: SuiteChoice[]
  change: (previous: SuiteChoice, next: SuiteChoice[]) => void
}) {
  return <>
    <p>{t('suiteSettings')}</p>
    {choices.map(({ item, platform, index, id }, i) => {
      const entry = catalog.cases.find(row => sameItem(row.item, item))!
      const candidates = entry.candidates.filter(c => c.index === index && c.platform === platform)
      const current = choices[i]
      const group = choices.filter(c => sameItem(c.item, item) && c.platform === platform)
      const extra = entry.script.steps.findIndex((step, j) => appliesTo(step, platform) &&
        !group.some(c => c.index === j + 1))
      return <section key={i} className={Style.item}>
        <strong>{item.name} · {platformName(platform)}</strong>
        <label>{t('suiteEffective')} · <code>{entry.effectiveVersion.slice(0, 12)}</code>
          <select data-flow="suite-checkpoint" value={index}
            onChange={e => change(current, [{ item, platform, index: Number(e.currentTarget.value) }])}>
            {entry.script.steps.map((step, j) => appliesTo(step, platform) &&
              <option value={j + 1} key={j} disabled={group.some(c => c !== current && c.index === j + 1)}>
                {t('suiteStep', { index: j + 1 })}
              </option>)}
          </select>
        </label>
        <label>{t('baselineTitle')}
          <select data-flow="suite-baseline" value={id ?? ''} onChange={e => {
            const saved = candidates.find(c => c.id === e.currentTarget.value)
            change(current, [{ item, platform, index, ...(saved && { id: saved.id, revision: saved.revision }) }])
          }}>
            <option value="">{t('suiteNoBaseline')}</option>
            {candidates.map(c => <option key={c.id} value={c.id}>{c.note} · {c.revision.slice(0, 12)}</option>)}
          </select>
        </label>
        {extra >= 0 && group.at(-1) === current &&
          <button type="button" onClick={() => change(current, [current, { item, platform, index: extra + 1 }])}>
            {t('suiteAddStep')}
          </button>}
        {group.length > 1 && <button type="button" onClick={() => change(current, [])}>{t('regressionRemove')}</button>}
      </section>
    })}
  </>
})

export const EnvironmentScope = observer(function EnvironmentScope({ review, name, environment }: {
  review: EnvironmentReview
  name: (device: string) => string
  environment: string
}) {
  return <section className={Style.item} data-flow="suite-origin">
    <strong>{t('environmentTitle')} · {environment}</strong>
    {review.apps.map((app, i) => <p key={i}>
      {name(app.device)} · {app.alias} → {app.bundle || '—'} · {t('visualVersion')} {app.version ?? t('suiteVersionMissing')}
    </p>)}
  </section>
})

const messages = {
  missing: () => t('suiteNoBaseline'), unavailable: () => t('suiteImageFailed'),
  passed: () => t('suiteImagePassed'), different: () => t('suiteImageDifferent'),
}

export const SuiteImages = observer(function SuiteImages({ visuals, name }: {
  visuals: SuiteVisual[]
  name: (key: string) => string
}) {
  return <>{visuals.map((row, i) => <p data-suite-visual={row.status} key={i}>
    {name(row.device)} · {t('suiteStep', { index: row.index })}
    {row.revision && <> · <code>{row.revision.slice(0, 12)}</code></>}
    <br />{messages[row.status]()} {row.total !== undefined && <span>· {row.changed} / {row.total}</span>}
  </p>)}</>
})
