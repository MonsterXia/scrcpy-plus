// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import type { ITarget } from 'common/types'
import type { DeploymentCommand, DeploymentPreview, DeploymentRow, Platform } from 'common/automation/deployment'
import { variableNames, type Workflow } from 'common/automation/workflow'
import { smokeEvidence, smokeMatches } from 'common/automation/smoke'
import { smokeNotes } from 'common/automation/workflowLabels'
import { workflowRequirements } from 'common/automation/workflowProject'
import { WorkflowRunButton, type TapReview } from './WorkflowRunButton'
import { ProjectIssues } from './WorkflowProject'
import { useWorkflowBindings, WorkflowVariables, type WorkflowBindings } from './WorkflowVariables'
import { phonePlatforms } from 'common/automation/phone'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import Style from './DeploymentDialog.module.scss'

interface Props {
  script: Workflow
  environment?: string
  review: TapReview
  requireAssertions: boolean
  smoke(id: string, selected: string[], data: WorkflowBindings): void
  project: NonNullable<Workflow['project']>
  targets: ITarget[]
  close(): void
}

const messages: Record<DeploymentRow['status'], () => string> = {
  ready: () => t('deployReady'),
  missing: () => t('deployMissing'),
  unsupported: () => t('deployUnsupported'),
  invalid: () => t('deployInvalid'),
  mismatch: () => t('deployMismatch'),
  disconnected: () => t('deployDisconnected'),
  'user-changed': () => t('deployUserChanged'),
  installing: () => t('deployInstalling'),
  rejected: () => t('deployRejected'),
  signature: () => t('deploySignature'),
  trust: () => t('deployTrust'),
  unavailable: () => t('deployUnavailable'),
  busy: () => t('deployBusy'),
  changed: () => t('deployChanged'),
  unknown: () => t('deployUnknown'),
  cancelled: () => t('deployCancelled'),
  success: () => t('deploySuccess'),
}

export default observer(function DeploymentDialog({
  project, environment, targets, script, review, requireAssertions, smoke, close,
}: Props) {
  const apps = Object.keys(project.apps)
  const [app, setApp] = useState(apps[0])
  const [preview, setPreview] = useState<DeploymentPreview>()
  const [busy, setBusy] = useState<'choosing' | 'running'>()
  const [stopping, setStopping] = useState(false)
  const [failed, setFailed] = useState(false)
  const id = useRef<string | undefined>(undefined)
  const revision = useRef(0)
  const ready = preview?.rows.filter(row => row.status === 'ready').length ?? 0
  const finished = preview?.state === 'finished'
  const [selected, setSelected] = useState<string[]>([])
  const names = script?.steps.some(step => step.action === 'open_link') ? [] : variableNames(script?.steps ?? [])
  const bindings = useWorkflowBindings(targets, selected, names)
  const conflict = preview?.rows.some(row => selected.includes(row.key) && !smokeMatches(script, app, row))
  const issues = targets.filter(target => selected.includes(target.key)).flatMap(target =>
    workflowRequirements(script, target.key, target.platform, requireAssertions))

  function discard() {
    revision.current++
    if (id.current) void main.projectDeployment({ command: 'discard', id: id.current }).catch(() => {})
    id.current = undefined
  }
  useEffect(() => {
    if (environment) void requestPreview({ command: 'restore', environment, project, app, targets })
    return discard
  }, [app, environment])

  function choose(platform: Platform) {
    return requestPreview(id.current
      ? { command: 'choose', platform, id: id.current }
      : { command: 'choose', platform, project, app, targets, ...(environment && { environment }) })
  }

  async function requestPreview(request: DeploymentCommand) {
    const current = ++revision.current
    setBusy('choosing')
    setFailed(false)
    try {
      const { preview } = await main.projectDeployment(request)
      if (!preview) throw Error()
      if (current !== revision.current) {
        void main.projectDeployment({ command: 'discard', id: preview.id }).catch(() => {})
        return
      }
      id.current = preview.id
      setPreview(preview)
    } catch {
      if (current !== revision.current) return
      discard()
      setPreview(undefined)
      setFailed(true)
    }
    setBusy(undefined)
  }

  async function confirm() {
    const token = id.current
    if (!token || busy || !ready) return
    setBusy('running')
    setFailed(false)
    let polling = true
    const refresh = async () => {
      try {
        const result = await main.projectDeployment({ command: 'status', id: token })
        if (polling && result.preview && id.current === token) setPreview(result.preview)
      } catch { /* The final response supersedes any missed progress. */ }
      if (polling && id.current === token) timer = setTimeout(refresh, 400)
    }
    let timer = setTimeout(refresh, 250)
    try {
      const result = await main.projectDeployment({ command: 'confirm', id: token })
      if (!result.preview) throw Error()
      setSelected(result.preview.rows.filter(row => !smokeEvidence(row).reason).map(row => row.key))
      setPreview(result.preview)
    } catch {
      discard()
      setFailed(true)
      setPreview(undefined)
    } finally {
      polling = false
      clearTimeout(timer)
      setBusy(undefined)
    }
  }

  async function cancel() {
    if (!id.current) return
    setStopping(true)
    try { await main.projectDeployment({ command: 'cancel', id: id.current }) }
    catch { setFailed(true); setStopping(false) }
  }

  const labels = { android: t('deployChooseApk'), harmony: t('deployChooseHap'), ios: t('deployChooseIpa') }
  const rows: DeploymentRow[] = preview?.rows ?? targets.map(({ key, platform }) => ({
    key, platform, expected: project.apps[app][platform], status: 'missing',
  }))
  return <Dialog title={t('deployTitle')} size="normal" contentClassName={Style.content}
    onDismiss={busy ? undefined : close}
    footer={<DialogFooter>
      {busy === 'running' ? <button type="button" data-action="deploy-cancel" disabled={stopping}
        onClick={() => void cancel()}>{t(stopping ? 'deployStopping' : 'deployCancel')}</button> : <>
        {!finished && <button type="button" data-tone="primary" data-action="deploy-confirm"
          disabled={!!busy || !ready} onClick={() => void confirm()}>
          {t('deployConfirm', { count: ready })}
        </button>}
        {finished && review && <WorkflowRunButton smoke={targets} review={review} devices={selected}
          disabled={!!busy || !selected.length || !!conflict || !!issues.length || !bindings.ready} run={() => {
            const token = id.current
            if (!token) return
            id.current = undefined
            smoke(token, selected, bindings.data)
          }} />}
        <button type="button" disabled={!!busy} onClick={close}>{t('close')}</button>
      </>}
    </DialogFooter>}>
    <div className={Style.controls}>
      <label>{t('deployApp')}
        <select value={app} disabled={!!busy || finished} onChange={event => {
          setApp(event.target.value)
          setPreview(undefined)
          setFailed(false)
        }}>
          {apps.map(key => <option key={key} value={key}>{key}</option>)}
        </select>
      </label>
      {!finished && phonePlatforms.map(platform =>
        rows.some(row => row.platform === platform) &&
        <button key={platform} type="button" disabled={!!busy} data-choose={platform} onClick={() => void choose(platform)}>
          {labels[platform]}
        </button>)}
    </div>
    {!finished && environment && <p>{t('deployEnvironmentHint')}</p>}
    {!finished && rows.some(row => row.platform === 'ios') && <p>{t('deployIpaHint')}</p>}
    <p role="status">{finished ? t('deployFinished', {
      count: rows.filter(row => row.status === 'success').length, total: rows.length,
    }) : t(busy === 'choosing' ? 'deployReading' : 'deployHint')}</p>
    {failed && <p role="alert">{t('deployFailed')}</p>}
    {finished && <p>{t('smokeHint')}</p>}
    {conflict && <p role="alert">{t('smokeConflict')}</p>}
    {!!issues.length && <ProjectIssues issues={issues} name={review.name} />}
    <ol>
      {rows.map(row => {
        const { key, platform, expected, status, file, metadata, user, cleanupFailed } = row
        const evidence = smokeEvidence(row)
        return <li key={key} data-deploy-device={key} data-status={status}>
          <div className={Style.device}>
            <strong>{targets.find(target => target.key === key)?.name ?? key}</strong>
            <span>{platform === 'android' ? 'Android' : platform === 'ios' ? 'iOS' : 'HarmonyOS'}</span>
            {user !== undefined && <span>{t('deployUser', { user })}</span>}
          </div>
          <code>{key}</code>
          {expected ? <p>{t('deployExpected', { identifier: expected })}</p> : <p>{t('deployNoMapping')}</p>}
          {file && <bdi>{file}</bdi>}
          {finished && metadata && <bdi>{metadata.identifier}</bdi>}
          {!finished && metadata && <div>
            <bdi>{metadata.identifier}</bdi>
            {metadata.version && <span>{t('deployVersion', { version: metadata.version })}</span>}
            {metadata.versionCode && <span>{t('deployCode', { code: metadata.versionCode })}</span>}
          </div>}
          <strong className={Style.result}>{messages[status]()}</strong>
          {finished && <>
            {smokeNotes(evidence, false).map(note => <p key={note}>{note}</p>)}
            <label><input type="checkbox" disabled={!!evidence.reason} checked={selected.includes(key)}
              onChange={e => setSelected(e.target.checked ? [...selected, key] : selected.filter(item => item !== key))} />
              {t('smokeInclude', { name: targets.find(target => target.key === key)?.name ?? key })}
            </label>
          </>}
          {cleanupFailed && <p role="alert">{t('deployCleanup')}</p>}
        </li>
      })}
    </ol>
    {finished && !!names.length && !!selected.length && <WorkflowVariables kind="run" bindings={bindings}
      name={key => targets.find(target => target.key === key)?.name ?? key} />}
  </Dialog>
})
