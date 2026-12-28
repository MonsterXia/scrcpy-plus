// SPDX-License-Identifier: MIT
import { observer } from 'mobx-react-lite'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { AndroidProcessTarget } from 'common/androidPerformance'
import { t } from 'common/util'
import { PerformanceHistory, type Point } from './performanceHistory'
import { Trends, note, reading, networkNote } from './PerformanceTrends'
import PerformanceComparison, { type Capture } from './PerformanceComparison'
import Style from './AndroidPerformance.module.scss'

interface Props {
  device: string
  model?: string
  target?: AndroidProcessTarget
  bundle?: string
}

export default observer(function AndroidPerformance({ device, model, target, bundle }: Props) {
  const [comparison, setComparison] = useState<{ capture?: Capture }>()
  const [includeFrames, setIncludeFrames] = useState(false)
  const [includeNetwork, setIncludeNetwork] = useState(false)
  const [run, setRun] = useState<{ target: AndroidProcessTarget; bundle: string; identity: string }>()
  const [mode, setMode] = useState<'running' | 'paused' | 'stopped'>('stopped')
  const [points, setPoints] = useState<Point[]>([])
  const history = useRef<PerformanceHistory>(undefined)
  const identity = JSON.stringify([target, bundle])
  const clock = useMemo(() => new Intl.DateTimeFormat(undefined, {
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }), [])
  const matches = run && run.identity === identity

  useEffect(() => {
    if (!run) return
    const timeline = history.current!
    if (!matches) {
      if (mode !== 'stopped') {
        timeline.append(Date.now(), { state: 'changed' })
        setPoints(timeline.points)
        setMode('stopped')
      }
      return
    }
    if (mode !== 'running') return
    let active = true
    let timer: ReturnType<typeof setTimeout> | undefined
    let request: string | undefined
    async function sample(target: AndroidProcessTarget) {
      const time = Date.now()
      request = crypto.randomUUID()
      const next = await main.sampleAndroidProcess(device, request, target).catch(() => ({ state: 'unavailable' as const }))
      request = undefined
      if (!active) return
      const ended = timeline.append(time, next)
      setPoints(timeline.points)
      if (ended) setMode('stopped')
      else timer = setTimeout(() => void sample(target), 2000)
    }
    void sample(run.target)
    return () => {
      active = false
      clearTimeout(timer)
      if (request) void main.sampleAndroidProcess(device, request).catch(() => {})
    }
  }, [device, matches, mode, run])

  function start() {
    if (!target || !bundle) return
    history.current = new PerformanceHistory()
    setPoints([])
    setRun({ target: { ...target, ...(includeFrames && { bundle }), ...(includeNetwork && { network: true }) },
      bundle, identity })
    setMode('running')
  }
  function pause() {
    history.current!.append(Date.now(), { state: 'paused' })
    setPoints(history.current!.points)
    setMode('paused')
  }
  const sampling = mode !== 'stopped' && matches
  function openComparison() {
    const readings = points[0]?.state === 'paused' ? points.slice(1) : points
    setComparison({ capture: run && mode !== 'running' && readings.length ? {
      points: readings, bundle: run.bundle, process: run.target.name, model,
    } : undefined })
  }
  return <>
  <section className={Style.panel} data-sampling={mode} aria-label={t('processSampleTitle')}>
    <div className={Style.bar}>
      <strong>{t('processSampleTitle')}</strong>
      <label className={Style.frameOption}>
        <input type="checkbox" data-network-enable checked={includeNetwork} disabled={!!sampling}
          onChange={event => setIncludeNetwork(event.currentTarget.checked)} />
        {t('processNetworkOption')}
      </label>
      <label className={Style.frameOption}>
        <input type="checkbox" data-frames-enable checked={includeFrames} disabled={!!sampling}
          onChange={event => setIncludeFrames(event.currentTarget.checked)} />
        {t('appFrameOption')}
      </label>
      {run && <span role="status">{t('processSampleTarget', { bundle: run.bundle, name: run.target.name,
        pid: run.target.pid, user: run.target.user })} · {t(mode === 'running' ? 'processSampleRunning' :
          mode === 'paused' ? 'processSamplePaused' : 'processSampleStopped')}</span>}
      <div>
        <button type="button" data-action="performance-comparison"
          onClick={openComparison}>{t('perfCompare')}</button>
        {sampling ? <>
          <button type="button" onClick={mode === 'paused' ? () => setMode('running') : pause}>
            {t(mode === 'paused' ? 'resume' : 'pause')}
          </button>
          <button type="button" onClick={() => setMode('stopped')}>{t('processSampleStop')}</button>
        </> : <button type="button" disabled={!target || !bundle} onClick={start}>{t('processSampleStart')}</button>}
      </div>
    </div>
    {!run && <p>{t('processSampleHint')}</p>}
    {includeFrames && !sampling && (!target || !bundle) && <p>{t('appFrameUnlinked')}</p>}
    {run && <>
      {run.target.network && <p data-network-scope="">{t('processNetworkScope', { uid: run.target.uid })}</p>}
      {points.length > 0 && <Trends points={points} clock={clock} network={run.target.network} />}
      <p>{t('processSampleMethod')}</p>
      <div className={Style.history}>
        <table aria-label={t('processSampleTitle')}>
          <thead><tr>
            <th>{t('processSampleTime')}</th><th>{t('processSampleCpu')}</th><th>{t('processSampleRss')}</th>
            <th>{t('processSampleFps')}</th>
            {run.target.network && <><th>{t('processNetworkRx')}</th><th>{t('processNetworkTx')}</th></>}
            <th>{t('processSampleStatus')}</th>
          </tr></thead>
          <tbody>{points.map((point, index) => <tr key={index} data-point={point.state}>
            <td>{clock.format(point.time)}</td><td>{reading(point.cpu)}</td>
            <td>{reading(point.memory)}</td><td>{reading(point.fps)}</td>
            {run.target.network && <><td>{point.rx ?? '—'}</td><td>{point.tx ?? '—'}</td></>}
            <td>{note(point)} {networkNote(point)}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </>}
  </section>
  {comparison && <PerformanceComparison close={() => setComparison(undefined)} capture={comparison.capture} />}
  </>
})
