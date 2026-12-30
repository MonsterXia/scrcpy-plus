// SPDX-License-Identifier: MIT
import { useEffect, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import type { ITarget } from 'common/types'
import type { WorkflowResponse } from 'common/automation/desktopWorkflow'
import { variableNames, type WorkflowStep } from 'common/automation/workflow'
import { mappedApp, type WorkflowProject } from 'common/automation/workflowProject'
import { variableTarget } from 'common/automation/workflowRetry'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { WorkflowTap } from './WorkflowTap'
import { stepSummary } from './WorkflowSteps'
import Style from './AutomationPanel.module.scss'

export interface TapReview {
  readOnly?: boolean
  active: boolean
  targets: ITarget[]
  name: (device: string) => string
  steps: WorkflowStep[]
  projectAt?: (index: number) => WorkflowProject | undefined
  suggestions: WeakMap<WorkflowStep, { label: string; role: string }>
  change: (steps: WorkflowStep[]) => void
}

interface Props {
  review: TapReview
  devices: string[]
  retry?: boolean
  suite?: boolean
  smoke?: ITarget[]
  disabled: boolean
  run: () => void
}

function coordinateTaps({ steps, targets }: TapReview, devices: string[]) {
  const platforms = devices.map(key => targets.find(d => d.key === key)?.platform)
  return steps.flatMap((step, index) => {
    if (step.action !== 'tap' || !('x' in step)) return []
    const applicable = devices.filter((_, i) => !step.platform || step.platform === platforms[i])
    return applicable.length ? [{ step, index, applicable }] : []
  })
}

function linkRisks({ steps, targets, projectAt, name }: TapReview, devices: string[]) {
  return steps.flatMap((step, index) => {
    if (step.action !== 'open_link') return []
    const applicable = devices.flatMap(key => {
      const platform = targets.find(d => d.key === key)?.platform
      if (!platform || (step.platform && step.platform !== platform)) return []
      const app = mappedApp(projectAt?.(index), step.app, platform)
      return [name(key) + ' · ' + (app ?? step.app)]
    })
    return [{ index, summary: stepSummary(step), applicable }]
  })
}

// Keep bindings and execution options with the original run/retry button.
// A stale selection or draft must not inherit approval from the dialog.
export const WorkflowRunButton = observer(function WorkflowRunButton({
  review, devices, retry, smoke, disabled, run, suite,
}: Props) {
  const { active, targets, steps } = review
  const links = linkRisks(review, devices)
  const identities = devices.map(key => variableTarget(targets, key))
  const scope = JSON.stringify([identities, links])
  const blocked = disabled || (!!links.length && (!!smoke || identities.includes(undefined)))
  const [pending, setPending] = useState<{ scope: string; steps: WorkflowStep[] }>()
  const close = () => setPending(undefined)
  const current = pending && !blocked && active && pending.scope === scope && pending.steps === steps
  useEffect(() => {
    if (pending && !current) setPending(undefined)
  }, [pending, current])
  // A refresh can temporarily empty the live inventory. Determine applicable
  // taps from the frozen deployment, keeping the live scope for invalidation.
  const taps = coordinateTaps(smoke ? { ...review, targets: smoke } : review, devices)
  const needsReview = !!(taps.length || links.length)
  return (
    <>
      <button type="button" data-action={suite ? 'suite-run' : smoke ? 'deploy-smoke' : retry ? 'flow-retry' : 'flow-run'}
        className={retry || smoke ? undefined : Style.primary} disabled={blocked}
        data-tone={smoke || suite ? 'primary' : undefined}
        aria-haspopup={needsReview ? 'dialog' : undefined}
        onClick={() => needsReview ? setPending({ scope, steps }) : run()}>
        {!retry && !smoke && !suite && <span className="icon-play" aria-hidden="true" />}
        {suite ? t('suiteRun') : smoke ? t('smokeConfirm', { count: devices.length }) :
          retry ? t('flowRetrySelected', { count: devices.length }) : t('flowRun')}
      </button>
      {current && <RunRisks review={review} devices={devices} taps={taps} links={links} close={close}
        proceed={() => { close(); run() }} />}
    </>
  )
})

const RunRisks = observer(function RunRisks({ review, devices, taps, links, close, proceed }: {
  review: TapReview
  devices: string[]
  taps: ReturnType<typeof coordinateTaps>
  links: ReturnType<typeof linkRisks>
  close: () => void
  proceed: () => void
}) {
  const typed = variableNames(review.steps.filter(step => step.action === 'type'))
  const shared = variableNames(review.steps.filter(step => step.action === 'open_link')).filter(key => typed.includes(key))
  const { name, steps, suggestions, change } = review
  const [editing, setEditing] = useState<number>()
  const [orientations, setOrientations] = useState<WorkflowResponse['orientations']>()
  useEffect(() => {
    if (!taps.length) return
    let current = true
    void main.phoneWorkflow({ command: 'tap-orientations', devices })
      .then(result => { if (current) setOrientations(result.orientations ?? []) })
      .catch(() => { if (current) setOrientations([]) })
    return () => { current = false }
  }, [])
  const selected = taps.find(item => item.index === editing)
  if (selected) return (
    <WorkflowTap step={selected.step} suggestion={suggestions.get(selected.step)}
      close={() => setEditing(undefined)}
      save={next => {
        change(steps.map((step, i) => i === selected.index ? next : step))
        close()
      }} />
  )
  return (
    <Dialog title={t(links.length ? 'flowLinkRiskTitle' : 'flowRiskTitle')} onDismiss={close} footer={
      <DialogFooter>
        <button type="button" data-action="flow-risk-run" disabled={!!taps.length && !orientations} onClick={proceed}>
          {t(links.length ? 'flowLinkRiskRun' : 'flowRiskRun')}
        </button>
        <button type="button" data-action="flow-risk-cancel" data-confirm-cancel="" onClick={close}>
          {t('cancel')}
        </button>
      </DialogFooter>
    }>
      <div className={Style.tapRisks}>
        {!!links.length && <>
          <p>{t('flowLinkRiskHint')}</p>
          <p>{t('flowLinkPrivacy')}</p>
          {!!shared.length && <p role="alert">{t('flowLinkShared', { names: shared.join(', ') })}</p>}
          {links.map(({ index, summary, applicable }) => (
            <section key={index} className={Style.suggestion} data-link-risk={index + 1}>
              <strong>{index + 1} · {summary}</strong>
              {applicable.length ? applicable.map((line, i) => <div key={i}>{line}</div>) : <p>{t('flowNotApplicable')}</p>}
            </section>
          ))}
        </>}
        {!!taps.length && <p>{t('flowPointRisk')} {t('flowRiskHint')}</p>}
        {taps.map(({ step, index, applicable }) => {
          const suggestion = suggestions.get(step)
          const orientation = (key: string) => orientations?.[devices.indexOf(key)]
          const conflicts = applicable.filter(key => step.orientation && orientation(key) &&
            orientation(key) !== step.orientation)
          const unknown = applicable.filter(key => step.orientation && !orientation(key))
          return (
            <section key={index} className={Style.suggestion} data-tap-risk={index + 1}>
              <div className={Style.bar}>
                <strong>{t('flowRiskStep', { index: index + 1, point: stepSummary(step) })}</strong>
                <button type="button" data-action="flow-risk-edit" disabled={review.readOnly} onClick={() => setEditing(index)}>
                  {t('flowRiskEdit', { index: index + 1 })}
                </button>
              </div>
              {!!conflicts.length && <strong className={Style.danger} data-risk-conflict="">
                {t('flowRiskConflict', { devices: conflicts.map(name).join(', ') })}
              </strong>}
              {orientations && !!unknown.length &&
                <p>{t('flowRiskUnknown', { devices: unknown.map(name).join(', ') })}</p>}
              {suggestion && <p data-risk-suggestion="">{t('flowSuggestedTarget', suggestion)}</p>}
            </section>
          )
        })}
      </div>
    </Dialog>
  )
})
