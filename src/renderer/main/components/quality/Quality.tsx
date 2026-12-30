// SPDX-License-Identifier: MIT
import { useEffect, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import { visualLabels } from 'common/automation/visualLabels'
import { WorkflowHistoryDialog } from '../devices/WorkflowHistory'
import { VisualHistoryDialog } from '../devices/VisualHistoryDialog'
import PerformanceComparison from '../process/PerformanceComparison'
import { checkedSummaries } from '../process/performanceSummary'
import store from '../../store'
import type { HomeShortcut } from '../../workspace'
import { logEvidence } from './logEvidence'
import type { QualityRun } from './runSummary'
import Style from './Quality.module.scss'

async function historySummary() {
  const { history } = await main.phoneWorkflow({ command: 'history' })
  if (!history) throw Error()
  const failures = history.entries.filter(entry => entry.failed)
  return {
    enabled: !!history.limit, count: history.entries.length, failed: failures.length,
    latest: failures.at(-1)?.failures,
  }
}

async function visualResults() {
  const { visuals } = await main.phoneWorkflow({ command: 'visual-list' })
  if (!visuals) throw Error()
  const results = visuals.map(row => visualLabels(row, false, false).status)
  return { count: results.length, failed: results.filter(v => v === 'fail').length,
    unknown: results.filter(v => v === 'unavailable').length }
}

async function readResults() {
  const [history, visual, performance, exports] = await Promise.allSettled([
    historySummary(), visualResults(),
    (async () => checkedSummaries(await main.getMainStore('performanceSummaries'))?.length)(),
    (async () => main.getQualityExports())(),
  ])
  return {
    history: history.status === 'fulfilled' ? history.value : undefined,
    visual: visual.status === 'fulfilled' ? visual.value : undefined,
    performance: performance.status === 'fulfilled' ? performance.value : undefined,
    reports: exports.status === 'fulfilled' ? exports.value : undefined,
  }
}

function Steps({ steps }: { steps?: number[] }) {
  return steps?.length ? <p data-quality-steps>{t('historyFailureSteps', { steps: steps.join(', ') })}</p> : null
}

function Projects({ run }: { run?: QualityRun }) {
  const labels = {
    failed: t('qualityFailed'), passed: t('qualityPassed'), cancelled: t('flowCancelled'),
    executed: t('qualityExecuted'), incomplete: t('qualityIncomplete'),
  }
  function open() {
    store.selectPanel('projects')
    if (run && !run.editing) requestAnimationFrame(() => {
      if (store.panel === 'projects') document.querySelector<HTMLElement>('#panel-projects [data-project-results]')?.focus()
    })
  }
  return <section data-quality="projects" data-quality-run={run?.state ?? 'empty'}>
    <h2>{t('workspaceProjects')}<small>{t('qualityTemporary')}</small></h2>
    {run ? <>
      <strong>{labels[run.state]} · {t('historyMillis', { ms: run.elapsedMs })}</strong>
      <Steps steps={run.failures} />
      <p>{t(run.editing ? 'qualityEditing' : 'qualityReleased')}</p>
    </> : <p>{t('qualityNoRun')}</p>}
    <button type="button" data-quality-open="projects" onClick={open}>
      {t(run && !run.editing ? 'qualityReturn' : 'workspaceProjects')}
    </button>
  </section>
}

const Logs = observer(function Logs() {
  const device = store.toolDevice
  const ready = store.ready && device && store.overviewTarget?.key === device.key &&
    !store.overviewTargetIsFallback && !device.ambiguousIdentity && device.platform !== 'ios' &&
    (!device.state || device.state === 'ready') && !store.discoveryErrors?.includes(device.platform)
  const evidence = logEvidence(ready ? device : null)
  return <section data-quality="logs">
    <h2>{t('qualityLogs')}<small>{t('qualityTemporary')}</small></h2>
    <p>{!ready ? t('qualityDevice') : evidence.state === 'ready'
      ? t('qualityExceptions', { ...evidence }) : t(evidence.state === 'released' ? 'qualityLogsReleased' : 'qualityNoLogs')}</p>
    <button type="button" disabled={!ready} data-quality-open="logs"
      onClick={() => store.selectPanel('hilog')}>{t('deviceLogs')}</button>
  </section>
})

export default observer(function Quality({ run, onShortcut }: {
  run?: QualityRun; onShortcut: (shortcut: HomeShortcut) => void
}) {
  const [dialog, setDialog] = useState<'visual' | 'history' | 'performance'>()
  const [revision, refresh] = useState(0)
  const [data, setData] = useState<Awaited<ReturnType<typeof readResults>>>()
  useEffect(() => {
    if (dialog) return
    let live = true
    setData(undefined)
    void readResults().then(results => { if (live) setData(results) })
    return () => { live = false }
  }, [dialog, revision, run])
  const close = () => setDialog(undefined)
  const { history, visual, performance, reports } = data ?? {}
  const missing = data ? <p role="alert">{t('qualityUnavailable')}</p> : <p>{t('qualityLoading')}</p>
  const sources = { mirror: t('plusDevices'), workflow: t('workspaceProjects'), visual: t('visualHistory') }
  return <div className={Style.quality}>
    <header>
      <h1>{t('workspaceQuality')}</h1>
      <button type="button" onClick={() => refresh(revision + 1)}>{t('refresh')}</button>
    </header>
    <div className={Style.groups}>
      <Projects run={run} />
      <section data-quality="history" data-quality-history={history &&
        (!history.enabled ? 'off' : history.count ? 'saved' : 'empty')}>
        <h2>{t('historyTitle')}<small>{t('qualityLocal')}</small></h2>
        {!history ? missing : <>
          {!history.enabled && <p>{t('qualityOff')}</p>}
          {!!history.count && <>
            <strong data-quality-failures>{t('qualityHistory', { count: history.count, failed: history.failed })}</strong>
            {!!history.latest?.length && <div>{t('qualityLatest')}<Steps steps={history.latest} /></div>}
          </>}
          {history.enabled && !history.count && <p>{t('historyEmpty')}</p>}
        </>}
        <button type="button" data-quality-open="history" aria-haspopup="dialog"
          onClick={() => setDialog('history')}>{t('historyTitle')}</button>
      </section>
      <section data-quality="visual">
        <h2>{t('visualHistory')}<small>{t('qualityLocal')}</small></h2>
        {!visual ? missing : <p>{visual.count ? t('qualityVisual', visual) : t('qualityNoVisual')}</p>}
        <button type="button" data-quality-open="visual" aria-haspopup="dialog"
          onClick={() => setDialog('visual')}>{t('visualHistory')}</button>
      </section>
      <section data-quality="performance">
        <h2>{t('qualityPerformance')}<small>{t('qualityLocal')}</small></h2>
        {performance === undefined ? missing : <p>{performance
          ? t('qualitySummaries', { count: performance }) : t('qualityNoPerformance')}</p>}
        {!!run?.samples && <p>{t('qualitySamples', { count: run.samples })}</p>}
        <button type="button" data-quality-open="performance" aria-haspopup="dialog"
          onClick={() => setDialog('performance')}>{t('perfCompare')}</button>
      </section>
      <Logs />
      <section data-quality="exports">
        <h2>{t('qualityReports')}<small>{t('qualityExported')}</small></h2>
        <p>{t('qualityTracking')}</p>
        {!reports ? missing : !reports.length ? <p>{t('qualityNoExports')}</p> :
          <ul>{reports.map(({ source, at, available }, i) => <li key={i}>
            <button type="button" data-quality-report={source} onClick={() => {
              if (source === 'visual') return setDialog('visual')
              if (source === 'mirror') onShortcut({ destination: 'mirror' })
              store.selectPanel(source === 'workflow' ? 'projects' : 'devices')
            }}>{sources[source]}</button>
            {' '}{new Date(at).toLocaleString()} · {t(available ? 'qualityAvailable' : 'qualityMoved')}
          </li>)}</ul>}
      </section>
    </div>
    {dialog === 'history' && <WorkflowHistoryDialog close={close} />}
    {dialog === 'visual' && <VisualHistoryDialog close={close} />}
    {dialog === 'performance' && <PerformanceComparison close={close} />}
  </div>
})
