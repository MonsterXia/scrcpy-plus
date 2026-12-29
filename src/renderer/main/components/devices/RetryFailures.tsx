// SPDX-License-Identifier: MIT
import { useEffect, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import type { ITarget } from 'common/types'
import type { WorkflowRunInfo } from 'common/automation/desktopWorkflow'
import type { WorkflowReport } from 'common/automation/workflow'
import { workflowIdentity } from 'common/automation/workflowRetry'
import { reason } from 'common/automation/workflowLabels'
import { useWorkflowBindings, WorkflowVariables, type WorkflowBindings } from './WorkflowVariables'
import Style from './AutomationPanel.module.scss'

interface Props {
  report: WorkflowReport
  runInfo: WorkflowRunInfo
  targets: ITarget[]
  name: (device: string) => string
  names: string[]
  retry: (selected: string[], data: WorkflowBindings) => void
}

export const RetryFailures = observer(function RetryFailures({
  report,
  runInfo,
  targets,
  name,
  names,
  retry,
}: Props) {
  const [selected, setSelected] = useState<string[]>([])
  const [confirmed, setConfirmed] = useState(false)
  const failed = report.results.filter((row) => !row.passed && !row.noApplicableSteps && !row.smoke?.reason)
  const eligible = runInfo.eligible.filter(
    ({ device, identity }) => workflowIdentity(targets, device) === identity,
  )
  const keys = eligible.map(({ device }) => device)
  const scope = JSON.stringify(keys)
  useEffect(() => {
    setSelected([])
    setConfirmed(false)
  }, [scope])
  const chosen = selected.filter((device) => keys.includes(device))
  const bindings = useWorkflowBindings(targets, chosen, names)
  useEffect(() => setConfirmed(false), [bindings.data])
  if (!failed.length) return null
  return (
    <fieldset className={Style.retry}>
      <h3>{t('flowRetryTitle')}</h3>
      {eligible.length < failed.length && <p>{t('flowRetryExcluded')}</p>}
      {eligible.length > 0 && (
        <>
          <p>{t('flowRetryHint')}</p>
          {eligible.map(({ device }) => {
            const failure = failed.find((row) => row.device === device)!.steps.find((step) => !step.ok)!
            return (
              <label key={device}>
                <input
                  type="checkbox"
                  data-retry-device={device}
                  checked={chosen.includes(device)}
                  onChange={(e) => {
                    setConfirmed(false)
                    setSelected(
                      e.currentTarget.checked ? [...chosen, device] : chosen.filter((d) => d !== device),
                    )
                  }}
                />
                {t('flowRetryDevice', { device: name(device), step: failure.index, reason: reason(failure) })}
              </label>
            )
          })}
          {!!chosen.length && !!names.length && (
            <>
              <p>{t('flowRetryVariables')}</p>
              <WorkflowVariables kind="retry" bindings={bindings} name={name} />
            </>
          )}
          <label>
            <input
              type="checkbox"
              data-flow="confirm-retry"
              checked={confirmed}
              disabled={!chosen.length || !bindings.ready}
              onChange={(e) => setConfirmed(e.currentTarget.checked)}
            />
            {t('flowRetryConfirmed')}
          </label>
          <button
            type="button"
            data-action="flow-retry"
            disabled={!chosen.length || !bindings.ready || !confirmed}
            onClick={() => retry(chosen, bindings.data)}
          >
            {t('flowRetrySelected', { count: chosen.length })}
          </button>
        </>
      )}
    </fieldset>
  )
})
