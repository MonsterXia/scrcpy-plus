// SPDX-License-Identifier: MIT
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import type { ITarget, MirrorSession } from 'common/types'
import { mirrorStartAction } from 'common/mirrorSession'
import type {
  FailureImage,
  HomeProject,
  RecordingStatus,
  RunStatus,
  WorkflowResponse,
  WorkflowCheckpoint,
  WorkflowRunInfo,
  WorkflowSelection,
  WorkflowTimeline,
} from 'common/automation/desktopWorkflow'
import { maxDevices, maxParallel, maxSteps, variableNames } from 'common/automation/workflow'
import { workflowRequirements } from 'common/automation/workflowProject'
import { appendRecording } from 'common/automation/pageMap'
import { isAssertion } from 'common/automation/workflowVerdict'
import { useQualityRun } from '../quality/runSummary'
import { variableTarget } from 'common/automation/workflowRetry'
import type { Workflow, WorkflowReport, WorkflowStep } from 'common/automation/workflow'
import { CheckpointResults } from './CheckpointResults'
import { CheckpointBaselines } from './CheckpointBaselines'
import { CheckpointPicker } from './CheckpointPicker'
import { platformName } from 'common/automation/workflowLabels'
import { WorkflowSteps } from './WorkflowSteps'
import { WorkflowRunButton } from './WorkflowRunButton'
import { RecordedAssertionRow, type RecordedAssertion } from './RecordedAssertions'
import { WorkflowExample } from './WorkflowExample'
import { ProjectEditor, ProjectIssues } from './WorkflowProject'
import { WorkflowEnvironments } from './WorkflowEnvironments'
import type { ProjectEnvironment } from 'common/automation/projectEnvironment'
import { ControlPreview } from './WorkflowControls'
import { WorkflowDrafts } from './WorkflowDrafts'
import { WorkflowLibrary } from './WorkflowLibrary'
import { WorkflowSuiteDialog } from './WorkflowSuiteDialog'
import { WorkflowGroupView } from './WorkflowGroupView'
import { useWorkflowGroup } from './useWorkflowGroup'
import { WorkflowJson } from './WorkflowJson'
import { LinkVariables, useWorkflowBindings, WorkflowVariables, type WorkflowBindings, type DatasetAssignment } from './WorkflowVariables'
import { WorkflowResults } from './WorkflowResults'
import { WorkflowPerformance } from './WorkflowPerformance'
import { RunTimeline } from './RunTimeline'
import { WorkflowPerformancePicker } from './WorkflowPerformancePicker'
import { ReproductionNotice } from './WorkflowReproduction'
import { RetryFailures } from './RetryFailures'
import { WorkflowHistoryDialog } from './WorkflowHistory'
import DeploymentDialog from './DeploymentDialog'
import { LayoutComparison } from './LayoutComparison'
import { WorkflowEntries } from './WorkflowEntries'
import { usePageMap } from './usePageMap'
import { PageMapButton } from './PageMapDialog'
import Style from './AutomationPanel.module.scss'
import { deviceLabels } from './deviceProfiles'
import { receiveDuringRun, workflowLogFor, type WorkflowLog } from '../deviceLogs/workflowLogs'

interface Props {
  active: boolean
  projectPage?: boolean
  projectJump?: HomeProject
  targets: ITarget[]
  emulators?: ITarget[]
  initial: string[]
  sessions: MirrorSession[]
  setBusy: (busy: boolean) => void
}

const errorMessages = {
  group: () => t('flowGroupStale'),
  busy: () => t('flowBusy'),
  invalid: () => t('flowRunError'),
  unavailable: () => t('flowUnavailable'),
  blocked: () => t('plusDeviceStartBlocked'),
  record: () => t('flowRecordFail'),
  uncertain: () => t('flowUncertain'),
}

export default observer(function AutomationPanel({
  active, projectPage, targets: phones, emulators = [], initial, sessions, setBusy, projectJump,
}: Props) {
  const ready = phones.filter(
    (d) =>
      d.state === 'ready' && d.transport !== 'receiver' && (d.platform !== 'ios' || d.transport === 'usb'),
  )
  const targets = [...phones, ...emulators]
  const runTargets = [...ready, ...emulators]
  const keys = runTargets.map(device => device.key)
  const [draft, setScript] = useState<Workflow>({ version: 1, steps: [] })
  const [selection, setSelection] = useState<{
    profile: ProjectEnvironment; script: Workflow; preset?: DatasetAssignment; originalGroup?: string
  }>()
  const [environments, showEnvironments] = useState(false)
  const script = selection?.script ?? draft
  const group = useWorkflowGroup(active, initial, keys, targets, sessions, !script.reproduction)
  const { devices, select: setSelected } = group
  const selectedEmulators = devices.filter(key => emulators.some(device => device.key === key))
  const selectedPhones = devices.filter(key => !selectedEmulators.includes(key))
  const hasEmulators = selectedEmulators.length > 0
  const pages = usePageMap(active, script, devices, phones)
  const selectable = ready.map(device => device.key).filter(group.selectable)
  const stream = workflowLogFor(ready)
  const availableLog = stream && devices.includes(stream.device) ? stream : undefined
  const [log, setLog] = useState<WorkflowLog>()
  useEffect(() => {
    if (!active || log !== availableLog) setLog(undefined)
  }, [active, availableLog, log])
  const { steps } = script
  const links = steps.filter(step => step.action === 'open_link')
  const hasLinks = !!links.length
  const privateNames = variableNames(links)
  // Keep suggestions outside the script. Object identity follows reordering
  // and undo but cannot transfer to an imported or replaced step.
  const suggestions = useRef(new WeakMap<WorkflowStep, { label: string; role: string }>())
  const [recommendFor, setRecommendFor] = useState<string>()
  const recommendationTarget = devices.length === 1 && ready.some(d => d.key === devices[0] && d.platform !== 'ios')
    ? variableTarget(targets, devices[0]) : undefined
  const [assertions, setAssertions] = useState<RecordedAssertion[]>([])
  const [undo, setUndo] = useState<{ script: Workflow; assertions: RecordedAssertion[]; restoreGroup?: { id?: string } }>()
  const [panel, setPanel] = useState<'json' | 'library' | 'example' | 'project' | 'drafts'>()
  const [initialControl, setInitialControl] = useState<string>()
  const [initialLinks, setInitialLinks] = useState(false)
  const [parallelism, setParallelism] = useState(maxParallel)
  const [requireAssertions, setRequireAssertions] = useState(false)
  const [recording, setRecording] = useState<RecordingStatus>()
  const [pending, setPending] = useState(false)
  const [running, setRunning] = useState<RunStatus>()
  const [report, setReport] = useState<WorkflowReport>()
  const [runInfo, setRunInfo] = useState<WorkflowRunInfo>()
  const [timing, setTiming] = useState<WorkflowResponse['timing']>()
  const [sampling, setSampling] = useState<WorkflowSelection[]>([])
  const [timelines, setTimelines] = useState<WorkflowTimeline[]>([])
  const keepTimelines = useRef(false)
  const [runNames, setRunNames] = useState(new Map<string, string>())
  const [platforms, setPlatforms] = useState(new Map<string, ITarget['platform']>())
  const [captureFailures, setCaptureFailures] = useState(false)
  const [images, setImages] = useState<FailureImage[]>()
  const [checkpoints, setCheckpoints] = useState<number[]>([])
  const [captured, setCaptured] = useState<{
    groups: WorkflowCheckpoint[]
    index: number
    targets: Pick<ITarget, 'key' | 'name' | 'platform'>[]
  }>()
  const current = captured?.groups.find(group => group.index === captured.index)
  const captureRun = current?.runId
  const keepCheckpoint = useRef(false)
  const [showBaselines, setShowBaselines] = useState(false)
  useEffect(() => () => { keepCheckpoint.current = false }, [])
  useEffect(() => () => {
    if (captureRun !== undefined) releaseCheckpoint(captureRun)
  }, [captureRun])
  const discardCurrent = () => {
    if (!current || !captured) return
    const groups = captured.groups.filter(group => group !== current)
    if (!groups.length) return setCaptured(undefined)
    releaseCheckpoint(current.runId, current.index)
    const next = groups.find(group => group.index > current.index) ?? groups[groups.length - 1]
    setCaptured({ ...captured, groups, index: next.index })
  }
  const clearCheckpoint = () => {
    setCheckpoints([])
    setCaptured(undefined)
    keepCheckpoint.current = false
  }
  const captureRequested = useRef(false)
  const clearResults = () => {
    clearCheckpoint()
    setReport(undefined)
    setRunInfo(undefined)
    setTiming(undefined)
    setTimelines([])
    setImages(undefined)
    setCaptureFailures(false)
    captureRequested.current = false
  }
  const [notice, setNotice] = useState('')
  const [showHistory, setShowHistory] = useState(false)
  const [deployment, setDeployment] = useState<ITarget[]>()
  const [comparison, setComparison] = useState<ITarget[]>()
  const [entries, setEntries] = useState<ITarget[]>()
  const [historyFailed, setHistoryFailed] = useState(false)
  const [error, setError] = useState<keyof typeof errorMessages | { skipped: number }>()
  const revision = useRef(0)
  const libraryButton = useRef<HTMLButtonElement>(null)
  const projectButton = useRef<HTMLButtonElement>(null)
  const dataArea = useRef<HTMLFieldSetElement>(null)
  const draftButton = useRef<HTMLButtonElement>(null)
  const draftFocus = useRef<HTMLButtonElement | null>(null)
  useLayoutEffect(() => {
    // An animation frame can run while the native draft dialog still owns focus.
    const target = draftFocus.current
    draftFocus.current = null
    if (active) target?.focus()
  }, [active, panel])
  const runArea = useRef<HTMLDivElement>(null)
  const names = variableNames(steps)
  const bindings = useWorkflowBindings(targets, devices, names, selection?.preset)
  const [suites, showSuites] = useState<'library' | 'environment'>()
  const [suiteRunning, setSuiteRunning] = useState(false)
  const busy = !!(running || recording || pending || group.loading || suiteRunning)
  const editing = panel === 'json' || panel === 'project'
  const [sampleCount, setSampleCount] = useState(0)
  useQualityRun(report, steps, sampleCount, editing)
  const [libraryJump, setLibraryJump] = useState<HomeProject>()
  const [jumpBlocked, setJumpBlocked] = useState(false)
  useEffect(() => {
    setJumpBlocked(false)
    if (panel !== 'library') setLibraryJump(undefined)
  }, [panel, active])
  // Consume each Home click once. Never queue a change for when editing or a run ends.
  useEffect(() => {
    if (!projectJump || !active) return
    if (selection || suites || running || pending || recording || (panel && panel !== 'library')) {
      setJumpBlocked(true)
      return
    }
    setLibraryJump(projectJump)
    setPanel('library')
  }, [projectJump])
  const labels = deviceLabels(phones)
  const name = (key: string) => {
    const emulator = emulators.find(device => device.key === key)
    if (emulator) return 'Android · ' + emulator.connectionId
    const item = labels.get(key)
    if (!item) return t('targetNotConnected')
    const platform = item.device.platform === 'ios' ? 'iOS' : item.device.platform === 'android' ? 'Android' : 'HarmonyOS'
    return item.detail + ' · ' + platform
  }
  const groupView = group.view(name)
  const reset = () => {
    setNotice('')
    setHistoryFailed(false)
    setError(undefined)
  }
  const replace = (next: Workflow, restoreGroup?: { id?: string }, proposals: RecordedAssertion[] = []) => {
    setUndo({ script: draft, assertions, restoreGroup })
    setSelection(undefined)
    setAssertions(proposals)
    if (next === script) return
    reset()
    clearResults()
    setScript(next)
    bindings.clear()
    if (next.reproduction) setSelected([])
  }
  function activate(next: Workflow, profile?: ProjectEnvironment, preset?: DatasetAssignment) {
    reset()
    clearResults()
    bindings.clear()
    pages.clear()
    setUndo(undefined)
    setDeployment(undefined)
    setComparison(undefined)
    setEntries(undefined)
    setShowHistory(false)
    setShowBaselines(false)
    setSampling([])
    setLog(undefined)
    setPanel(undefined)
    const originalGroup = selection ? selection.originalGroup : group.groupId
    if (!profile) void group.load(originalGroup, undefined, !draft.reproduction)
    setSelection(profile ? { profile, script: next, preset, originalGroup } : undefined)
    showEnvironments(false)
  }
  const load = (next: Workflow, groupId?: string) => {
    replace(next, { id: group.groupId })
    void group.load(groupId, undefined, !next.reproduction)
  }
  const change = (steps: WorkflowStep[]) =>
    replace({ ...script, steps }, undefined, assertions.filter(item => steps.includes(item.step)))
  const decide = (item: RecordedAssertion, assertion?: WorkflowStep) => {
    const after = steps.indexOf(item.step)
    if (after < 0 || (assertion && steps.length >= maxSteps)) return
    const rest = assertions.filter(other => other !== item)
    if (!assertion) return replace(script, undefined, rest)
    const next = steps.slice()
    next.splice(after + 1, 0, assertion)
    replace({ ...script, steps: next }, undefined, rest)
  }
  function valid(result: WorkflowResponse) {
    if (!result.error) return true
    setError(result.error === 'BUSY' ? 'busy' : result.error === 'INVALID_ARGUMENT' ? 'invalid' : 'unavailable')
    return false
  }
  async function record() {
    if (devices.length !== 1 || hasEmulators || busy) return
    reset()
    bindings.clear()
    setPending(true)
    clearResults()
    setPanel(undefined)
    const device = devices[0]
    const pageMap = pages.take('recording', devices)
    try {
      const session = sessions.find((s) => s.deviceKey === device)
      const action = mirrorStartAction(session)
      if (action === 'blocked') {
        setError('blocked')
        return
      }
      if (action !== 'reuse') await main.showScreencast(device)
      const result = await main.phoneWorkflow({
        command: 'record',
        device,
        ...(pageMap && { pageMap }),
        ...(recommendFor && recommendFor === recommendationTarget && { suggestAssertions: true }),
        capacity: maxSteps - steps.length,
      })
      if (!result.recording) throw Error()
      setRecording(result.recording)
      if (session) void main.focusMirror(device).catch(() => {})
    } catch {
      setError('record')
    } finally {
      setPending(false)
    }
  }
  async function finish(discard = false) {
    if (pending) return
    revision.current++
    setPending(true)
    try {
      const response = await main.phoneWorkflow(discard ? { command: 'discard' } : {
        command: 'finish', ...(pages.recording() && { prefix: script }),
      })
      if (!valid(response)) return
      pages.accept(discard ? undefined : response.pageTrace)
      setRecording(undefined)
      setRecommendFor(undefined)
      const captured = response.captured
      if (!captured) return
      for (const { index, label, role } of captured.suggestions ?? []) {
        const step = captured.script.steps[index]
        if (step?.action === 'tap' && 'x' in step) suggestions.current.set(step, { label, role })
      }
      if (captured.script.steps.length) {
        const next = appendRecording(steps, captured.script.steps)
        const proposals = (captured.assertions ?? []).map(({ index, text, delayMs }) =>
          ({ id: revision.current + '-' + index, text, delayMs, step: next[steps.length + index] }))
        replace({ ...script, steps: next }, undefined, proposals)
        if (recommendFor && !proposals.length) setNotice(t('flowNoAssertionSuggestions'))
      } else setNotice(t('flowNoSteps'))
      if (captured.skipped) setError({ skipped: captured.skipped })
    } catch {
      setError('unavailable')
    } finally {
      setPending(false)
    }
  }
  async function run(selected: string[], data: WorkflowBindings, retryOf?: number, deploymentId?: string) {
    if (busy || editing || !selected.length || !steps.length) return
    const smoke = !!deploymentId || (retryOf !== undefined && !!report?.results[0]?.smoke)
    if (hasLinks) {
      const identities = selected.map(key => variableTarget(targets, key))
      if (smoke || !identities.every(id => id !== undefined) ||
          (data.variableTargets && identities.some((id, index) => data.variableTargets?.[index] !== id))) {
        setError('unavailable')
        return
      }
      data = { ...data, variableTargets: identities }
    }
    const collect = !smoke && !hasLinks
    const pageMap = pages.take('workflow', collect ? selected : [])
    reset()
    clearResults()
    captureRequested.current = collect && captureFailures
    keepCheckpoint.current = collect && checkpoints.length > 0
    const participants = targets.filter(t => selected.includes(t.key)).map(({ key, platform }) =>
      ({ key, platform, name: name(key) }))
    setRunNames(new Map(deploymentId && deployment
      ? deployment.map(target => [target.key, target.name + ' · ' + platformName(target.platform)])
      : selected.map((device) => [device, name(device)])))
    setPlatforms(new Map(participants.map(target => [target.key, target.platform])))
    setPanel(undefined)
    setRunning({
      steps: steps.length,
      cancelling: false,
      progress: selected.map((device) => ({ device, completed: 0 })),
    })
    bindings.clear()
    const stopReceiving = receiveDuringRun(collect && log === availableLog ? log : undefined, selected)
    keepTimelines.current = collect
    const performance = sampling.filter(item => selected.includes(item.device) && ready.some(device =>
      device.key === item.device && device.platform === 'android' && !device.ambiguousIdentity &&
      !device.transientIdentity && device.androidAttachment === item.attachment))
    setLog(undefined)
    try {
      const result = await main.phoneWorkflow({
        command: 'run',
        devices: selected,
        ...(pageMap && { pageMap }),
        ...(!smoke && retryOf === undefined && group.connections && { groupConnections: group.connections }),
        ...(deploymentId && { deploymentId }),
        retryOf,
        script,
        ...data,
        parallelism,
        requireAssertions,
        ...(hasLinks ? { linkConfirmed: true } : { captureFailures: collect && captureFailures }),
        ...(collect && performance.length && { performance }),
        ...(collect && checkpoints.length > 0 &&
          (checkpoints.length === 1 ? { checkpoint: checkpoints[0] } : { checkpoints })),
      })
      if (result.error === 'NOT_FOUND' && group.connections && retryOf === undefined) {
        group.invalidate()
        setError('group')
      } else if (valid(result)) {
        pages.accept(result.pageTrace)
        setHistoryFailed(!!result.historyFailed)
        setReport(result.report)
        setRunInfo(result.runInfo)
        setTiming(result.timing)
        const matching = result.performance?.filter(row => row.runId === result.runInfo?.id) ?? []
        setSampleCount(matching.reduce((count, row) => count + row.samples.length, 0))
        if (keepTimelines.current) setTimelines(matching)
        if (captureRequested.current) setImages(result.failureImages)
        const groups = result.checkpoints ?? (result.checkpoint && [result.checkpoint])
        if (groups?.length) {
          if (keepCheckpoint.current) setCaptured({ groups, index: groups[0].index, targets: participants })
          else releaseCheckpoint(groups[0].runId)
        }
      }
    } catch {
      setError('uncertain')
    } finally {
      stopReceiving?.()
      revision.current++
      setRunning(undefined)
    }
  }
  async function cancel() {
    if (!running?.cancelling) {
      setRunning((s) => s && { ...s, cancelling: true })
      try {
        valid(await main.phoneWorkflow({ command: 'cancel' }))
      } catch {
        setError('unavailable')
        setRunning((s) => s && { ...s, cancelling: false })
      }
    }
  }

  useEffect(() => {
    if (!recording && !pending && (!active || recommendationTarget !== recommendFor))
      setRecommendFor(undefined)
  }, [active, recommendationTarget, recording, pending, recommendFor])
  useEffect(() => {
    if (!active) {
      showEnvironments(false)
      setShowBaselines(false)
      setShowHistory(false)
      setSampling([])
      keepTimelines.current = false
      setTimelines([])
      setDeployment(undefined)
      setComparison(undefined)
      setEntries(undefined)
      clearCheckpoint()
      bindings.clear()
      setCaptureFailures(false)
      setImages(undefined)
      captureRequested.current = false
    }
  }, [active])
  useEffect(() => {
    setBusy(busy)
  }, [busy, setBusy])
  useEffect(() => {
    if (!active && recording && !pending && !error) void finish()
  }, [active, !!recording, pending])
  useEffect(() => {
    if (report || running) runArea.current?.scrollIntoView?.({ block: 'nearest' })
  }, [report, !!running])
  useEffect(() => {
    if ((!running && !recording) || pending || recording?.stopped) return
    const id = ++revision.current
    let timer: ReturnType<typeof setTimeout>
    const refresh = async () => {
      try {
        const state = await main.phoneWorkflow({ command: 'status' })
        if (revision.current !== id) return
        if (state.recording) setRecording(state.recording)
        if (state.running) setRunning(state.running)
      } catch {
        if (revision.current === id) setError('unavailable')
      }
      if (revision.current === id) timer = setTimeout(refresh, 500)
    }
    timer = setTimeout(refresh, 250)
    return () => {
      revision.current++
      clearTimeout(timer)
    }
  }, [!!running, !!recording, pending, recording?.stopped])

  const phoneLimit = Math.min(selectable.length, maxDevices - selectedEmulators.length)
  const all = selectedPhones.length === phoneLimit
  const selectLabel = emulators.length
    ? all ? t('flowDeselectPhysical') : t('flowSelectPhysical', { count: phoneLimit })
    : all ? t('flowDeselect') : ready.length > maxDevices ? t('flowSelectFirst', { count: maxDevices }) : t('flowSelectAll')
  const canRecord = !selection && !busy && !editing && !hasEmulators && devices.length === 1 && steps.length < maxSteps
  const participants = runTargets.filter(target => devices.includes(target.key))
  const missing = participants.flatMap(target =>
    workflowRequirements(script, target.key, target.platform, requireAssertions && !!steps.length),
  )
  const canRun = !busy && !editing && steps.length > 0 && !!devices.length && bindings.ready && !missing.length
  const runName = (key: string) => runNames.get(key) ?? key
  const tapReview = { active, targets, steps, change, suggestions: suggestions.current, name, readOnly: !!selection,
    projectAt: () => script.project }
  const hasApps = !!script.project && !!Object.keys(script.project.apps).length
  const canDeploy = hasApps && !busy && !editing && !hasEmulators && !!selectedPhones.length
  const deploy = () => setDeployment(selectedPhones.map(key => ({ ...ready.find(d => d.key === key)! })))
  const blocked = !!selection || busy || editing

  return (
    <div className={Style.panel} data-automation>
      {projectPage && <div className={Style.projectNav} data-project-nav="" role="group" aria-label={t('workspaceProjects')}>
        <button type="button" data-project-link="library" disabled={blocked}
          onClick={() => { setPanel('library'); libraryButton.current?.focus() }}>{t('flowLibrary')}</button>
        <button type="button" data-project-link="project" disabled={blocked || panel === 'library'}
          onClick={() => { setInitialControl(undefined); setInitialLinks(false); setPanel('project'); projectButton.current?.focus() }}>
          {t('projectWorkspaceSettings')}
        </button>
        <button type="button" data-project-link="deploy" aria-haspopup="dialog"
          disabled={!canDeploy} onClick={deploy}>{t('deployTitle')}</button>
        <button type="button" data-project-link="data" disabled={!names.length || busy || editing}
          onClick={() => dataArea.current?.focus()}>{t('projectRunData')}</button>
        <button type="button" data-project-link="history" aria-haspopup="dialog" disabled={busy}
          onClick={() => setShowHistory(true)}>{t('historyTitle')}</button>
        <p role="status">{t(editing ? 'projectEditHint' : 'projectPrerequisites')}</p>
      </div>}
      <section className={Style.targets}>
        <div className={Style.bar}>
          <h2>
            {t('flowTargets')}{' '}
            <span className={Style.count}>
              {devices.length} / {keys.length}
            </span>
          </h2>
          {ready.length > 1 && (
            <button
              type="button"
              data-action="flow-select"
              disabled={busy || !phoneLimit}
              onClick={() => setSelected(all ? selectedEmulators : [...selectable.slice(0, phoneLimit), ...selectedEmulators])}
            >
              {selectLabel}
            </button>
          )}
          {hasApps && (
            <button type="button" data-action="flow-environments" aria-haspopup="dialog"
              disabled={busy || editing}
              onClick={() => showEnvironments(true)}>
              {t('environmentTitle')} · <span data-flow="active-environment">{selection?.profile.name ?? t('environmentBase')}</span>
            </button>
          )}
          {selection?.profile.suiteId && <button type="button" data-action="flow-environment-suite" aria-haspopup="dialog"
            disabled={busy || editing || !selectedPhones.length} onClick={() => showSuites('environment')}>{t('suiteDefault')}</button>}
          {hasApps && (
            <button type="button" data-action="flow-deploy" aria-haspopup="dialog"
              disabled={!canDeploy} onClick={deploy}>
              {t('deployTitle')}
            </button>
          )}
          {script.project && Object.keys(script.project.apps).length > 0 &&
            Object.keys(script.project.controls ?? {}).length >= 2 && (
            <>
            <button type="button" data-action="flow-compare-layout" aria-haspopup="dialog"
              disabled={busy || editing || hasEmulators || devices.length < 2}
              onClick={() => setComparison(devices.map(key => ({ ...ready.find(d => d.key === key)! })))}>
              {t('layoutCompareTitle')}
            </button>
            <button type="button" data-action="flow-entries" aria-haspopup="dialog"
              disabled={busy || editing || hasEmulators || !!selection}
              onClick={() => setEntries(devices.map(key => ({ ...ready.find(d => d.key === key)! })))}>
              {t('entriesTitle')}
            </button>
            </>
          )}
          {active && !hasLinks && <PageMapButton pages={pages} targets={ready.filter(target => devices.includes(target.key))}
            name={name} script={script} disabled={busy || editing} />}
          <button type="button" data-action="flow-history" aria-haspopup="dialog" disabled={busy}
            onClick={() => setShowHistory(true)}>
            {t('historyTitle')}
          </button>
          {recording ? (
            <>
              <button
                type="button"
                disabled={pending}
                data-action="flow-discard"
                onClick={() => void finish(true)}
              >
                {t('flowDiscard')}
              </button>
              <button
                type="button"
                disabled={pending}
                data-action="flow-finish"
                className={Style.primary}
                onClick={() => void finish()}
              >
                {t('flowStop')}
              </button>
            </>
          ) : (
            <button
              type="button"
              data-action="flow-record"
              disabled={!canRecord}
              onClick={() => void record()}
            >
              <span className={Style.dot} aria-hidden="true" />
              {t('flowStart')}
            </button>
          )}
          {active && !hasLinks && <WorkflowPerformancePicker targets={ready.filter(target => devices.includes(target.key))}
            name={name} disabled={busy} selected={sampling} onChange={setSampling} />}
        </div>
        {!!ready.length && (
          <div className={Style.devices}>
            {ready.map((target) => {
              const key = target.key
              const selected = devices.includes(key)
              return (
                <label key={key} data-selected={selected} title={key}>
                  <input
                    type="checkbox"
                    data-flow-device={key}
                    checked={selected}
                    disabled={busy || !group.selectable(key) || (!selected && devices.length >= maxDevices)}
                    onChange={() =>
                      setSelected(selected ? devices.filter((d) => d !== key) : [...devices, key])
                    }
                  />
                  <span>{name(key)}</span>
                </label>
              )
            })}
          </div>
        )}
        {!!emulators.length && (
          <fieldset data-flow="emulators" disabled={busy || !!group.groupId}>
            <legend>{t('flowEmulators')}</legend>
            <div className={Style.devices}>
              {emulators.map(({ key, connectionId }) => {
                const selected = devices.includes(key)
                return (
                  <label key={key} data-selected={selected}>
                    <input type="checkbox" data-flow-emulator={connectionId} checked={selected}
                      disabled={!selected && devices.length >= maxDevices}
                      onChange={() => setSelected(selected ? devices.filter(d => d !== key) : [...devices, key])} />
                    <span>{name(key)}</span>
                  </label>
                )
              })}
            </div>
          </fieldset>
        )}
        {!recording && recommendationTarget && (
          <label className={Style.recommend}>
            <input type="checkbox" data-flow="suggest-assertions" disabled={!canRecord}
              checked={recommendFor === recommendationTarget}
              onChange={e => setRecommendFor(e.currentTarget.checked ? recommendationTarget : undefined)} />
            {t('flowSuggestAssertions')}
          </label>
        )}
        {recording ? (
          <div className={Style.recording} role="status">
            <strong>
              {t('flowRecording', {
                name: name(recording.device),
                count: recording.count,
              })}
            </strong>
            <p>{t(recording.stopped ? 'flowStopped' : 'flowRecordingHint')}</p>
          </div>
        ) : (
          <div className={Style.bar}>
            <p>{t(emulators.length ? 'flowEmulatorHint' : keys.length ? 'flowChoose' : 'flowNoTargets')}</p>
            {!!keys.length && (
              <label className={Style.strict}>
                <input
                  type="checkbox"
                  data-flow="require-assertions"
                  disabled={busy || editing}
                  checked={requireAssertions}
                  onChange={e => setRequireAssertions(e.currentTarget.checked)}
                />
                {t('flowRequireAssertions')}
              </label>
            )}
          </div>
        )}
        <WorkflowGroupView {...groupView} disabled={busy || editing}
          choose={item => {
            bindings.clear()
            if (undo?.restoreGroup) setUndo({ script: undo.script, assertions: undo.assertions })
            groupView.choose(item)
          }} />
      </section>
      {jumpBlocked && <p role="status">{t('homeProjectSelect')}</p>}
      {!!notice && <p role="status">{notice}</p>}
      {!editing && script.reproduction && (
        <ReproductionNotice origin={script.reproduction} count={steps.length}
          targets={participants.map(target => target.platform)} />
      )}
      {showHistory && active && <WorkflowHistoryDialog script={script} close={() => setShowHistory(false)} />}
      {suites && <WorkflowSuiteDialog active={active} targets={phones} devices={selectedPhones} name={name}
        environment={suites === 'environment' && selection?.profile.suiteId ? selection.profile : undefined}
        preset={suites === 'environment' ? selection?.preset : undefined}
        groupConnections={group.connections} parallelism={parallelism} requireAssertions={requireAssertions}
        close={() => showSuites(undefined)} setRunning={value => {
          if (value) {
            clearResults()
            bindings.clear()
            pages.clear()
          }
          setSuiteRunning(value)
        }} />}
      {environments && active && <WorkflowEnvironments source={draft} current={script} active={selection?.profile}
        group={group} name={name} apply={activate} close={() => showEnvironments(false)} />}
      {deployment && script.project && active && (
        <DeploymentDialog key={selection?.profile.id} environment={selection?.profile.id}
          targets={deployment} project={script.project} script={script} close={() => setDeployment(undefined)}
          review={tapReview} requireAssertions={requireAssertions}
          smoke={(id, selected, data) => {
            setDeployment(undefined)
            void run(selected, data, undefined, id)
          }} />
      )}
      {comparison && script.project && active && (
        <LayoutComparison targets={comparison} project={script.project} close={() => setComparison(undefined)} />
      )}
      {entries && script.project && active && (
        <WorkflowEntries targets={entries} inventory={ready} steps={steps} project={script.project}
          save={project => replace({ ...script, project }, undefined, assertions)}
          close={() => setEntries(undefined)} />
      )}
      {!!error && <p role="alert">{typeof error === 'string' ? errorMessages[error]() : t('flowSkipped', { count: error.skipped })}</p>}
      {selection && <p>{t('environmentEditHint')}</p>}
      <fieldset disabled={busy || !!selection} className={Style.editor}>
        <div className={Style.bar}>
          <h2>
            {t('flowSteps')} <span className={Style.count}>{steps.length}</span>
          </h2>
          {undo && !editing && (
            <button type="button" data-action="flow-undo" onClick={() => {
              if (undo.restoreGroup && undo.restoreGroup.id !== group.groupId) {
                load(undo.script, undo.restoreGroup.id)
                setAssertions(undo.assertions)
              } else replace(undo.script, undefined, undo.assertions)
            }}>
              {t('flowUndo')}
            </button>
          )}
          {(!!steps.length || !!script.project) && !editing && (
            <button type="button" data-action="flow-clear" onClick={() => load({ version: 1, steps: [] })}>
              {t('flowClear')}
            </button>
          )}
          <button
            type="button"
            data-action="flow-example"
            disabled={editing || panel === 'library'}
            aria-haspopup="dialog"
            onClick={() => setPanel('example')}
          >
            {t('flowExample')}
          </button>
          <button
            type="button"
            data-action="flow-drafts"
            ref={draftButton}
            disabled={editing || panel === 'library'}
            aria-haspopup="dialog"
            onClick={() => setPanel('drafts')}
          >
            {t('flowDrafts')}
          </button>
          <button
            type="button"
            data-action="flow-library"
            ref={libraryButton}
            disabled={editing}
            aria-pressed={panel === 'library'}
            onClick={() => setPanel(panel === 'library' ? undefined : 'library')}
          >
            {t('flowLibrary')}
          </button>
          <button
            type="button"
            data-action="flow-project"
            ref={projectButton}
            disabled={panel === 'json'}
            aria-pressed={panel === 'project'}
            onClick={() => {
              setInitialControl(undefined)
              setInitialLinks(false)
              setPanel(panel === 'project' ? undefined : 'project')
            }}
          >
            {t('flowProject')}
          </button>
          <button
            type="button"
            data-action="flow-json"
            disabled={panel === 'project'}
            aria-pressed={panel === 'json'}
            onClick={() => setPanel(panel === 'json' ? undefined : 'json')}
          >
            {t('flowRaw')}
          </button>
        </div>
        {panel === 'example' && (
          <WorkflowExample steps={steps} load={load} close={() => setPanel(undefined)} />
        )}
        {panel === 'library' && <WorkflowLibrary active={active} script={script} groupId={group.groupId} change={load}
          projectJump={libraryJump} busy={busy} openSuites={() => showSuites('library')} />}
        {panel === 'drafts' && active && (
          <WorkflowDrafts
            close={(saved) => {
              draftFocus.current = (saved ? libraryButton : draftButton).current
              setPanel(saved ? 'library' : undefined)
              if (saved) setNotice(t('flowSaved'))
            }}
          />
        )}
        {!editing && !recording && assertions.length > 0 && (
          <div className={Style.assertions}>
            <h3>{t('flowAssertionPreview')}</h3>
            <p>{t('flowAssertionHint')}</p>
            {assertions.map(item => <RecordedAssertionRow key={item.id} item={item}
              after={steps.indexOf(item.step) + 1} full={steps.length >= maxSteps}
              decide={value => decide(item, value)} />)}
          </div>
        )}
        {!editing && !!steps.length && !steps.some(isAssertion) && (
          <p data-flow="unverified">{t('flowNoAssertions')}</p>
        )}
        {panel === 'project' ? (
          <ProjectEditor script={script} initialControl={initialControl} initialLinks={initialLinks}
            change={replace} close={() => setPanel(undefined)} />
        ) : panel === 'json' ? (
          <WorkflowJson active={active} script={script} change={replace} imported={load} close={() => setPanel(undefined)} />
        ) : (
          <WorkflowSteps steps={steps} controls={Object.keys(script.project?.controls ?? {})}
            change={change} suggestions={suggestions.current}
            editLinks={() => {
              setInitialLinks(true)
              setInitialControl(undefined)
              setPanel('project')
            }}
            editControl={control => {
              setInitialLinks(false)
              setInitialControl(control)
              setPanel('project')
            }} />
        )}
      </fieldset>
      {active && !editing && !!names.length && !running && (
        <fieldset ref={dataArea} tabIndex={-1} aria-label={t('projectRunData')} disabled={busy} className={Style.editor}>
          <LinkVariables.Provider value={privateNames}>
            <WorkflowVariables kind="run" bindings={bindings} name={name} />
          </LinkVariables.Provider>
        </fieldset>
      )}
      <div ref={runArea} className={Style.execution}>
        {hasLinks && !editing && <p data-flow="link-privacy">{t('flowLinkPrivacy')}</p>}
        {!busy && !editing && <ControlPreview script={script} name={name} targets={participants} />}
        {!busy && !editing && hasEmulators && (
          <div className={`${Style.bar} ${Style.sources}`} data-flow="source-preview">
            {devices.map(key => <span key={key}>
              {t(selectedEmulators.includes(key) ? 'plusEmulator' : 'flowPhysicalDevice')} · {name(key)}
            </span>)}
          </div>
        )}
        {!busy && !editing && !!missing.length && <ProjectIssues issues={missing} name={name} environment={!!selection} />}
        {historyFailed && <p role="alert">{t('historyWriteFailed')}</p>}
        <div className={Style.bar}>
          <label>
            {t('flowParallel')}
            <select
              disabled={busy}
              data-flow="parallelism"
              value={parallelism}
              onChange={(e) => setParallelism(Number(e.currentTarget.value))}
            >
              {Array.from({ length: maxParallel }, (_, i) => (
                <option key={i + 1} value={i + 1}>
                  {i + 1}
                </option>
              ))}
            </select>
          </label>
          {active && !running && !hasLinks && !!steps.length && <CheckpointPicker steps={steps} selected={checkpoints}
            disabled={busy || editing} change={setCheckpoints} />}
          {!running && !hasLinks && steps.some(isAssertion) && (
            <label className={Style.capture}>
              <input
                type="checkbox"
                data-flow="capture"
                disabled={busy || editing}
                checked={captureFailures}
                onChange={(e) => setCaptureFailures(e.currentTarget.checked)}
              />
              {t('flowCaptureFailure')}
            </label>
          )}
          {!running && !hasLinks && !!steps.length && availableLog && (
            <label className={Style.capture}>
              <input
                type="checkbox"
                data-flow="logs"
                disabled={busy || editing}
                checked={log === availableLog}
                onChange={e => setLog(e.currentTarget.checked ? availableLog : undefined)}
              />
              {t('flowReceiveLogs', { name: name(availableLog.device) })}
            </label>
          )}
          {running ? (
            <button
              type="button"
              data-action="flow-cancel"
              className={Style.danger}
              disabled={running.cancelling}
              onClick={() => void cancel()}
            >
              {t(running.cancelling ? 'flowCancelling' : 'flowCancel')}
            </button>
          ) : (
            <WorkflowRunButton key={selection?.profile.id} review={tapReview} devices={devices} disabled={!canRun}
              run={() => void run(devices, bindings.data)} />
          )}
        </div>
        {running && (
          <section role="status" className={Style.progress}>
            <strong>{t('flowRunning')}</strong>
            {running.progress.map(({ device, completed }) => (
              <div key={device}>
                <span>{runName(device)}</span>
                <progress max={running.steps} value={completed} />
                {completed} / {running.steps}
              </div>
            ))}
          </section>
        )}
        {active && !editing && !busy && <div className={Style.bar}>
          {captured && current && <CheckpointResults key={current.runId} result={current}
            navigation={{ groups: captured.groups, choose: index => setCaptured({ ...captured, index }) }}
            targets={captured.targets} discard={discardCurrent} />}
          <button type="button" data-action="flow-baselines" aria-haspopup="dialog"
            onClick={() => setShowBaselines(true)}>{t('baselineTitle')}</button>
        </div>}
        {active && showBaselines && <CheckpointBaselines checkpoint={current} names={runNames}
          close={() => { setShowBaselines(false); discardCurrent() }} />}
        {report && !editing && (
          <div data-project-results tabIndex={-1}>
            <WorkflowResults report={report} script={script} images={images} name={runName} runInfo={runInfo}
              timeline={active && runInfo && report.results.length > 0 &&
                <RunTimeline key={runInfo.id} report={report} steps={steps} timing={timing} run={runInfo}
                  name={runName} groups={captured?.groups} images={images} timelines={timelines} />}
              platforms={platforms}
              onRepair={active && !selection && !panel && !busy ? () => {
                // Leave the original in the editor. No device or binding is
                // implicitly selected for a trial of the saved copy.
                clearResults()
                setSelected([])
                bindings.clear()
                setPanel('library')
                setNotice(t('repairSaved'))
                requestAnimationFrame(() => libraryButton.current?.focus())
              } : undefined}
            />
            {!!timelines.length && <WorkflowPerformance timelines={timelines} steps={steps} name={runName} />}
            {active && runInfo && !report.passed && (
              <LinkVariables.Provider value={privateNames}>
                <RetryFailures
                  report={report}
                  review={tapReview}
                  runInfo={runInfo}
                  targets={phones}
                  name={runName}
                  names={names}
                  retry={(selected, data) => void run(selected, data, runInfo.id)}
                />
              </LinkVariables.Provider>
            )}
          </div>
        )}
      </div>
    </div>
  )
})

function releaseCheckpoint(runId: number, checkpointIndex?: number) {
  void main.phoneWorkflow({ command: 'checkpoint-discard', runId, checkpointIndex }).catch(() => {})
}
