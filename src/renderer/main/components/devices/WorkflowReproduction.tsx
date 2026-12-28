// SPDX-License-Identifier: MIT
import { useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import type { PhonePlatform } from 'common/automation/phone'
import { reproductionScript, type Reproduction } from 'common/automation/reproduction'
import { stepPermission, type DeviceReport, type Workflow } from 'common/automation/workflow'
import { actionNames, reason } from 'common/automation/workflowLabels'
import { isAssertion } from 'common/automation/workflowVerdict'
import Style from './WorkflowReproduction.module.scss'

export const ReproductionNotice = observer(function ReproductionNotice({ origin, count, targets }: {
  origin: Reproduction
  count: number
  targets: PhonePlatform[]
}) {
  const { issueId, platform, total, indices, uncertain } = origin
  const platforms = { android: 'Android', harmony: 'HarmonyOS', ios: 'iOS', unknown: t('reproUnknownPlatform') }
  return <div className={Style.notice} data-flow="reproduction-origin">
    <strong>{t('reproIssue', { id: issueId })}</strong>
    <p>{t('reproSource', { platform: platforms[platform], steps: indices.join(', '), total })}</p>
    {uncertain && <p data-repro-warning="unknown">{t('flowUncertain')}</p>}
    {(indices.length !== total || indices.length !== count) &&
      <p data-repro-warning="missing">{t('reproMissing')}</p>}
    {(platform === 'unknown' || targets.some(value => value !== platform)) &&
      <p data-repro-warning="environment">{t('reproDifferent')}</p>}
    <p>{t('reproRunHint')}</p>
  </div>
})

export const WorkflowReproduction = observer(function WorkflowReproduction({
  script, row, issueId, platform, onBusy,
}: {
  script: Workflow
  row: DeviceReport
  issueId: string
  platform: Reproduction['platform']
  onBusy: (busy: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState<number[]>([])
  const [result, setResult] = useState<'saved' | 'exists' | 'failed'>()
  const labels = actionNames()
  const recorded = new Map(row.steps.map(step => [step.index, step]))
  const failure = row.steps.find(step => !step.ok)
  const uncertain = failure?.outcome === 'unknown' || failure?.code === 'OUTCOME_UNKNOWN'
  const total = script.steps.length
  const file = selected.length ? reproductionScript(script, { issueId, platform, total, uncertain, indices: selected }) : undefined
  const save = async (script: Workflow) => {
    onBusy(true)
    setResult(undefined)
    try {
      const response = await main.phoneWorkflow({ command: 'export-file', script })
      if (response.exportStatus === 'saved') setResult('saved')
      else if (response.exportStatus !== 'cancelled') setResult(response.error === 'BUSY' ? 'exists' : 'failed')
    } catch {
      setResult('failed')
    } finally {
      onBusy(false)
    }
  }
  return <details className={Style.export} data-flow="reproduction"
    onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>{t('reproTitle')}</summary>
    {open && <>
    <p>{t('reproSelect')}</p>
    {uncertain && <p data-repro-warning="unknown">{t('flowUncertain')}</p>}
    {script.steps.map((step, i) => {
      const index = i + 1
      const report = recorded.get(index)
      return <label key={index}>
        <input type="checkbox" data-repro-step={index} checked={selected.includes(index)}
          onChange={e => {
            setResult(undefined)
            setSelected(e.currentTarget.checked ? [...selected, index].sort((a, b) => a - b) : selected.filter(n => n !== index))
          }} />
        <strong>{index} · {labels[step.action]}</strong>
        <span>{report ? reason(report) : t('reproNotRun')}</span>
        {stepPermission(step.action)?.access !== 'view' && <span>{t('reproRepeat')}</span>}
        <code>{step.action === 'type' ? t('reproEmpty') : JSON.stringify(step)}</code>
      </label>
    })}
    {selected.length < total && <p data-repro-warning="missing">{t('reproMissing')}</p>}
    {file && <>
      {!file.steps.some(isAssertion) && <p>{t('flowNoAssertions')}</p>}
      <pre tabIndex={0} data-flow="repro-preview">{JSON.stringify(file, null, 2)}</pre>
    </>}
    <button type="button" data-action="flow-export-repro" disabled={!file}
      onClick={() => file && void save(file)}>{t('reproSave')}</button>
    {result === 'saved' && <p role="status">{t('flowFileSaved')}</p>}
    {(result === 'failed' || result === 'exists') &&
      <p role="alert">{t(result === 'exists' ? 'flowFileExists' : 'flowFileWriteError')}</p>}
    </>}
  </details>
})
