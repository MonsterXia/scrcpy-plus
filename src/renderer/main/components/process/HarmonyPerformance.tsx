// SPDX-License-Identifier: MIT
import { observer } from 'mobx-react-lite'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { HarmonyProcessTarget } from 'common/harmonyPerformance'
import { t } from 'common/util'
import type { ProcessSnapshotRow } from './useProcessSnapshot'
import type { Point } from './performanceHistory'
import { Trends, note, reading } from './PerformanceTrends'
import Style from './AndroidPerformance.module.scss'

function identify(row?: ProcessSnapshotRow, generation?: number): HarmonyProcessTarget | undefined {
  if (!generation || !row?.bundleName || !/^[1-9]\d*$/.test(String(row.pid)) || Number(row.pid) > 0x7fffffff) return
  const { name, bundleName: bundle } = row
  if (name !== bundle && !(name.startsWith(bundle + ':') && /^[\w.-]+$/.test(name.slice(bundle.length + 1)))) return
  return { generation, pid: Number(row.pid), name, bundle }
}

function describe(point: Point) {
  if (point.state === 'denied') return t('processHarmonyDenied')
  if (point.state === 'unavailable') return t('processHarmonyUnavailable')
  if (point.memory === undefined) return note(point)
  return 'VmRSS ' + point.memory * 1024 + ' kB' + (point.state === 'gap' ? ' · ' + note(point) : '')
}

interface Props {
  device: string
  generation?: number
  selected?: ProcessSnapshotRow
}

// ProcessPanel keys this instance by device, connection and selected row.
export default observer(function HarmonyPerformance({ device, generation, selected }: Props) {
  const [run, setRun] = useState<HarmonyProcessTarget>()
  const [mode, setMode] = useState<'running' | 'paused' | 'stopped'>('stopped')
  const [points, setPoints] = useState<Point[]>([])
  const identity = useRef<{ start: string; uid: string }>(undefined)
  const clock = useMemo(() => new Intl.DateTimeFormat(undefined, {
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }), [])
  const target = identify(selected, generation)
  const expectedUid = selected?.uid ?? (selected?.user && /^\d+$/.test(selected.user) ? selected.user : undefined)

  useEffect(() => {
    if (!run || mode !== 'running') return
    let active = true
    let timer: ReturnType<typeof setTimeout> | undefined
    let request: string | undefined
    async function sample(target: HarmonyProcessTarget) {
      request = crypto.randomUUID()
      const next = await main.sampleHarmonyProcess(device, request, target).catch(() => ({ state: 'unavailable' as const }))
      request = undefined
      if (!active) return
      const point: Point = { time: Date.now(), state: next.state }
      if (next.state === 'ok') {
        identity.current ??= { start: next.start, uid: expectedUid ?? next.uid }
        if (identity.current.start !== next.start || identity.current.uid !== next.uid) point.state = 'changed'
        else point.memory = next.rssKiB / 1024
      }
      setPoints(previous => {
        const last = previous[0]?.time
        const gap = last !== undefined && (point.time <= last || point.time - last > 5000)
        return [gap && point.state === 'ok' ? { ...point, state: 'gap' as const } : point, ...previous.slice(0, 119)]
      })
      if (point.state !== 'ok') setMode('stopped')
      else timer = setTimeout(() => void sample(target), 2000)
    }
    void sample(run)
    return () => {
      active = false
      clearTimeout(timer)
      if (request) void main.sampleHarmonyProcess(device, request).catch(() => {})
    }
  }, [device, expectedUid, mode, run])

  function start() {
    if (!target) return
    identity.current = undefined
    setPoints([])
    setRun(target)
    setMode('running')
  }
  function pause() {
    const point: Point = { state: 'paused', time: Date.now() }
    setPoints(previous => [point, ...previous.slice(0, 119)])
    setMode('paused')
  }
  const status = mode === 'running' ? t('processSampleRunning') :
    mode === 'paused' ? t('processSamplePaused') : t('processSampleStopped')
  return <section className={Style.panel} data-harmony-performance="" data-sampling={mode} aria-label={t('processSampleTitle')}>
    <div className={Style.bar}>
      <strong>{t('processSampleTitle')}</strong>
      {target && <span role="status">{t('processHarmonyTarget', { name: target.name, pid: target.pid })} {run && '· ' + status}
        {mode === 'stopped' && points[0] && points[0].memory === undefined && points[0].state !== 'paused' &&
          ' · ' + describe(points[0])}</span>}
      <div>
        {mode === 'stopped' ? <button type="button" disabled={!target} onClick={start}>{t('processSampleStart')}</button> : <>
          <button type="button" onClick={mode === 'paused' ? () => setMode('running') : pause}>
            {t(mode === 'paused' ? 'resume' : 'pause')}
          </button>
          <button type="button" onClick={() => setMode('stopped')}>{t('processSampleStop')}</button>
        </>}
      </div>
    </div>
    <p>{target ? t('processHarmonyMethod', { pid: target.pid }) : t('processHarmonyHint')}</p>
    {points.length > 0 && <>
      <Trends points={points} clock={clock} series={['memory']} describe={describe} />
      <div className={Style.history}>
        <table aria-label={t('processSampleTitle')}>
          <thead><tr>
            <th>{t('processSampleTime')}</th><th>{t('processSampleRss')}</th><th>{t('processSampleStatus')}</th>
          </tr></thead>
          <tbody>{points.map((point, index) => <tr key={index} data-point={point.state}>
            <td>{clock.format(point.time)}</td><td>{reading(point.memory)}</td><td>{describe(point)}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </>}
  </section>
})
