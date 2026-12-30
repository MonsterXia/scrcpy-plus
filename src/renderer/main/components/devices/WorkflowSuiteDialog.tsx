// SPDX-License-Identifier: MIT
import { useEffect, useMemo, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import type { ITarget } from 'common/types'
import { variableNames } from 'common/automation/workflow'
import { actionNames, platformName, reason, verdictLabel } from 'common/automation/workflowLabels'
import { workflowRequirements } from 'common/automation/workflowProject'
import { workflowVerdict } from 'common/automation/workflowVerdict'
import { variableTarget } from 'common/automation/workflowRetry'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { WorkflowSuiteEditor, type PreparedSuite } from './WorkflowSuiteEditor'
import { runWorkflowSuite, type SuiteCase, type SuiteResult } from './runWorkflowSuite'
import { LinkVariables, useWorkflowBindings, WorkflowVariables } from './WorkflowVariables'
import { stepSummary } from './WorkflowSteps'
import { WorkflowRunButton, type TapReview } from './WorkflowRunButton'
import { ProjectIssues } from './WorkflowProject'
import { ReproductionNotice } from './WorkflowReproduction'
import Style from './WorkflowSuite.module.scss'

export interface SuiteProps {
  active: boolean
  targets: ITarget[]
  devices: string[]
  name: (device: string) => string
  groupConnections?: string[]
  parallelism: number
  requireAssertions: boolean
  setRunning: (running: boolean) => void
  close: () => void
}
const states = {
  pending: () => t('suitePending'), running: () => t('flowRunning'),
  executed: () => t('flowExecuted'), verified: () => t('flowVerified'), failed: () => t('flowFailed'),
  unknown: () => t('flowUnknown'), cancelled: () => t('flowCancelled'), skipped: () => t('suiteSkipped'),
  stale: () => t('suiteStale'),
}

interface Plan {
  cases: SuiteCase[]
  identities: string[]
  labels: Map<string, string>
  scope: string
}

const Results = observer(function Results({ rows, plan, finished }: {
  rows: SuiteResult[]; plan: Plan; finished: boolean
}) {
  const name = (device: string) => plan.labels.get(device) ?? device
  const labels = actionNames()
  return <div data-flow="suite-results" data-finished={finished} className={Style.stack} aria-live="polite">
    {rows.map(({ item, status, report, runId, cleanupFailed, historyFailed }, i) => (
      <section key={i} data-suite-result={status} data-run-id={runId} className={Style.item}>
        <strong>{i + 1}. {item.name} · {states[status]()}</strong>
        <code>{item.version.slice(0, 12)} {runId !== undefined && t('flowRunId', { id: runId })}</code>
        {status === 'unknown' && <p role="alert">{t('flowUncertain')}</p>}
        {historyFailed && <p role="alert">{t('historyWriteFailed')}</p>}
        {cleanupFailed && <p role="alert">{t('flowCleanup')}</p>}
        {!!report?.preflight?.length && <ProjectIssues name={name} issues={report.preflight} stopped />}
        {report?.results.map(row => <details key={row.device}>
          <summary>{name(row.device)} · {verdictLabel(workflowVerdict(row, plan.cases[i].script.steps))}</summary>
          {row.steps.map(step => <p key={step.index}>
            {step.index}. {labels[step.action]} · {step.ok && !step.link ? t('flowExecuted') : reason(step)}
          </p>)}
          {row.cleanupFailed && <p role="alert">{t('flowCleanup')}</p>}
        </details>)}
      </section>
    ))}
  </div>
})

export const WorkflowSuiteDialog = observer(function WorkflowSuiteDialog(props: SuiteProps) {
  const [prepared, setPrepared] = useState<PreparedSuite>()
  const [current, setCurrent] = useState<string>()
  if (!prepared) return props.active ? <WorkflowSuiteEditor close={props.close} current={current}
    prepare={next => { setCurrent(next.suite.id); setPrepared(next) }} /> : null
  return <SuiteRun {...props} {...prepared} edit={() => setPrepared(undefined)} />
})

const SuiteRun = observer(function SuiteRun({
  active, targets, devices, name, groupConnections, parallelism, requireAssertions, setRunning,
  close, cases, suite, edit,
}: SuiteProps & PreparedSuite & { edit: () => void }) {
  const [selected, setSelected] = useState(cases)
  const [plan, setPlan] = useState<Plan>()
  const [results, setResults] = useState<SuiteResult[]>()
  const [running, setBusy] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [stopOnFailure, setStop] = useState(true)
  const controller = useRef<AbortController | undefined>(undefined)
  const steps = useMemo(() => selected.flatMap(entry => entry.script.steps), [selected])
  const projects = selected.flatMap(entry => entry.script.steps.map(() => entry.script.project))
  const names = variableNames(steps)
  const bindings = useWorkflowBindings(targets, devices, names)
  const identities = devices.map(key => variableTarget(targets, key))
  const scope = JSON.stringify([identities, groupConnections])
  const participants = devices.flatMap(key => targets.filter(target => target.key === key))
  const review: TapReview = { active, targets, name, steps, projectAt: index => projects[index],
    readOnly: true, suggestions: new WeakMap(), change: () => {} }
  const stale = plan && scope !== plan.scope
  const issues = selected.map(({ script }) => participants.flatMap(target =>
    workflowRequirements(script, target.key, target.platform, requireAssertions)))
  const back = () => { setResults(undefined); setPlan(undefined) }
  useEffect(() => () => controller.current?.abort(), [])
  useEffect(() => {
    if (!active) {
      bindings.clear()
      if (!running && !results) setPlan(undefined)
    }
  }, [active])
  async function start() {
    if (controller.current || !active || !plan || stale || !bindings.ready) return
    const abort = new AbortController()
    controller.current = abort
    setRunning(true)
    setBusy(true)
    setStopping(false)
    bindings.clear()
    try {
      await runWorkflowSuite({
        cases: plan.cases, suiteId: suite.id, devices, variableTargets: plan.identities, groupConnections,
        bindings: bindings.data, parallelism, requireAssertions, stopOnFailure, signal: abort.signal,
        request: command => main.phoneWorkflow(command.command === 'run' &&
          command.script.steps.some(step => step.action === 'open_link')
          ? { ...command, linkConfirmed: true } : command),
        onChange: setResults,
      })
    } finally {
      controller.current = undefined
      setBusy(false)
      setRunning(false)
    }
  }
  const labels = actionNames()
  const ready = !!selected.length && !!devices.length && identities.every(id => id !== undefined) && bindings.ready
  return (
    <Dialog visible={active} size="wide" title={suite.name} onDismiss={running ? undefined : close} footer={
      <DialogFooter>
        {running && <button type="button" data-action="suite-cancel" data-tone="danger" disabled={stopping}
          onClick={() => { setStopping(true); controller.current?.abort() }}>{t(stopping ? 'flowCancelling' : 'flowCancel')}</button>}
        {!plan && <button type="button" data-action="suite-preview" data-tone="primary" disabled={!ready}
          onClick={() => {
            if (!identities.every(id => id !== undefined)) return
            setPlan({ cases: selected, identities, scope, labels: new Map(devices.map(key => [key, name(key)])) })
          }}>{t('suitePreview')}</button>}
        {plan && !results && <WorkflowRunButton suite review={review} devices={devices}
          disabled={!ready || !!stale || issues.some(list => list.length > 0)} run={() => void start()} />}
        {!running && <button type="button" data-action="suite-back" onClick={plan ? back : edit}>
          {t(plan ? 'suiteBack' : 'suiteEdit')}
        </button>}
        {!running && <button type="button" data-action="suite-close" onClick={close}>{t('close')}</button>}
      </DialogFooter>
    }>
      {plan && results ? <Results rows={results} plan={plan} finished={!running} /> :
        <div className={Style.stack} data-flow={plan ? 'suite-plan' : 'suite-subset'}>
          <strong>{t('flowTargets')} · {devices.map(name).join(', ') || t('suiteTargets')}</strong>
          {!plan && <>
            <button type="button" onClick={() => { bindings.clear(); setSelected(cases) }}>{t('flowSelectAll')}</button>
            {cases.map((entry, index) => <label key={index} className={Style.choice} data-suite-case={index}>
              <input type="checkbox" checked={selected.includes(entry)} onChange={() => {
                bindings.clear()
                setSelected(cases.filter(item => item === entry ? !selected.includes(item) : selected.includes(item)))
              }} />
              {entry.item.name} · <code>{entry.item.version.slice(0, 12)}</code>
            </label>)}
            <label className={Style.choice}>
              <input type="checkbox" data-flow="suite-stop" checked={stopOnFailure}
                onChange={event => setStop(event.currentTarget.checked)} />
              {t('suiteStop')}
            </label>
            {!!names.length && <LinkVariables.Provider value={variableNames(steps.filter(step => step.action === 'open_link'))}>
              <WorkflowVariables kind="run" bindings={bindings} name={name} />
            </LinkVariables.Provider>}
          </>}
          {plan && <>
            {stale && <p role="alert">{t('flowGroupChanged')}</p>}
            <p>{t(stopOnFailure ? 'suiteStop' : 'suiteContinue')} {t('suiteStartHint')}</p>
            {bindings.data.variableRows?.map(row => <p key={row.device}>{row.name} → {name(row.device)}</p>)}
            {plan.cases.map(({ script, item }, i) => (
              <section key={i} className={Style.item}>
                <strong>{i + 1}. {item.name} · <code>{item.version.slice(0, 12)}</code></strong>
                <p>{t('flowVariables')} · {variableNames(script.steps).join(', ') || '—'}</p>
                {script.reproduction && <ReproductionNotice origin={script.reproduction} count={script.steps.length}
                  targets={participants.map(target => target.platform)} />}
                {participants.map(target => {
                  const step = script.steps.find(s => !s.platform || s.platform === target.platform)
                  return <p key={target.key}>{name(target.key)} · {step
                    ? t('suiteFirst', { action: labels[step.action], detail: stepSummary(step) }) : t('flowNotApplicable')}</p>
                })}
                {Object.entries(script.project?.apps ?? {}).map(([key, mapping]) =>
                  <p key={key}>{key} · {Object.entries(mapping).map(([platform, id]) =>
                    platformName(platform as ITarget['platform']) + ' ' + id).join(', ')}</p>)}
                {!!issues[i].length && <ProjectIssues name={name} issues={issues[i]} />}
                <details>
                  <summary>{t('flowSteps')} · {script.steps.length}</summary>
                  {script.steps.map((step, index) => <p key={index}>
                    {index + 1}. {step.platform && platformName(step.platform)} {labels[step.action]} {stepSummary(step)}
                  </p>)}
                </details>
              </section>
            ))}
          </>}
        </div>}
    </Dialog>
  )
})
