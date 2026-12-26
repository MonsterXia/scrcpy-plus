// SPDX-License-Identifier: MIT
import { observer } from 'mobx-react-lite'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { AndroidProcessTarget } from 'common/androidPerformance'
import { t } from 'common/util'
import { PerformanceHistory, type Point } from './performanceHistory'
import Style from './AndroidPerformance.module.scss'

function note(point: Point) {
  switch (point.state) {
    case 'changed': return t('processSampleChanged')
    case 'gone': return t('processSampleGone')
    case 'unavailable': return t('processSampleUnavailable')
    case 'paused': return t('processSamplePaused')
    case 'gap': return t('processSampleGap')
    case 'baseline': return t('processSampleBaseline')
    default: return point.cpu === undefined || point.memory === undefined ? t('processSampleUnavailable') :
      point.fps === undefined ? t('processSampleNoMirror') : ''
  }
}

function reading(value?: number) {
  return value === undefined ? '—' : value.toFixed(1)
}

interface Props {
  device: string
  target?: AndroidProcessTarget
  bundle?: string
}

export default observer(function AndroidPerformance({ device, target, bundle }: Props) {
  const [run, setRun] = useState<{ target: AndroidProcessTarget; bundle: string; identity: string }>()
  const [mode, setMode] = useState<'running' | 'paused' | 'stopped'>('stopped')
  const [points, setPoints] = useState<Point[]>([])
  const history = useRef<PerformanceHistory>(undefined)
  const identity = JSON.stringify(target)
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
    setRun({ target, bundle, identity })
    setMode('running')
  }
  function pause() {
    history.current!.append(Date.now(), { state: 'paused' })
    setPoints(history.current!.points)
    setMode('paused')
  }
  const sampling = mode !== 'stopped' && matches
  return <section className={Style.panel} data-sampling={mode} aria-label={t('processSampleTitle')}>
    <div className={Style.bar}>
      <strong>{t('processSampleTitle')}</strong>
      {run && <span role="status">{t('processSampleTarget', { bundle: run.bundle, name: run.target.name,
        pid: run.target.pid, user: run.target.user })} · {t(mode === 'running' ? 'processSampleRunning' :
          mode === 'paused' ? 'processSamplePaused' : 'processSampleStopped')}</span>}
      <div>
        {sampling ? <>
          <button type="button" onClick={mode === 'paused' ? () => setMode('running') : pause}>
            {t(mode === 'paused' ? 'resume' : 'pause')}
          </button>
          <button type="button" onClick={() => setMode('stopped')}>{t('processSampleStop')}</button>
        </> : <button type="button" disabled={!target || !bundle} onClick={start}>{t('processSampleStart')}</button>}
      </div>
    </div>
    {!run && <p>{t('processSampleHint')}</p>}
    {run && <>
      <p>{t('processSampleMethod')}</p>
      <div className={Style.history}>
        <table aria-label={t('processSampleTitle')}>
          <thead><tr>
            <th>{t('processSampleTime')}</th><th>{t('processSampleCpu')}</th><th>{t('processSampleRss')}</th>
            <th>{t('processSampleFps')}</th><th>{t('processSampleStatus')}</th>
          </tr></thead>
          <tbody>{points.map((point, index) => <tr key={index} data-point={point.state}>
            <td>{clock.format(point.time)}</td><td>{reading(point.cpu)}</td>
            <td>{reading(point.memory)}</td><td>{reading(point.fps)}</td><td>{note(point)}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </>}
  </section>
})
