// SPDX-License-Identifier: MIT
import { observer } from 'mobx-react-lite'
import { useLayoutEffect, useRef, useState } from 'react'
import type { IosPerformanceTarget } from 'common/iosWorkspace'
import { t } from 'common/util'
import { Trends } from '../process/PerformanceTrends'
import type { Point } from '../process/performanceHistory'
import { deviceErrorText } from './deviceErrorText'
import Style from './IosDeviceTools.module.scss'

const clock = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})

export function samplingError(error: string) {
  switch (error.split(': ').pop()) {
    case 'developer-services': return t('iosSampleDenied')
    case 'developer-usb-version': return t('iosSampleVersion')
    case 'metric-unavailable': return t('iosSampleMissing')
    default: return deviceErrorText(error)
  }
}

export default observer(function IosPerformance({ deviceKey, target }: {
  deviceKey: string
  target: IosPerformanceTarget
}) {
  const [mode, setMode] = useState<'running' | 'paused' | 'stopped'>('running')
  const [error, setError] = useState('')
  const [points, setPoints] = useState<Point[]>([])
  const heading = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => { heading.current?.focus() }, [])
  useLayoutEffect(() => {
    if (mode !== 'running') return
    let active = true
    let first = true
    let pending: string | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    async function read() {
      const id = window.crypto.randomUUID()
      pending = id
      try {
        const rows = await main.runIosWorkspace(deviceKey, { op: 'performance', ...target }, id)
        if (!active) return
        const bytes = rows[0]?.rssBytes
        if (rows.length !== 1 || !Number.isSafeInteger(bytes) || bytes < 0) throw Error('metric-unavailable')
        const time = Date.now()
        const resumed = first
        first = false
        setPoints(old => {
          const gap = old.length > 0 && (resumed || time <= old[0].time || time - old[0].time > 5000)
          return [{ time, memory: bytes / 1048576, state: gap ? 'gap' : 'ok' }, ...old.slice(0, 119)]
        })
        timer = setTimeout(read, 1000)
      } catch (cause) {
        if (!active) return
        setError(String(cause))
        setMode('stopped')
      } finally {
        pending = undefined
      }
    }
    void read()
    return () => {
      active = false
      clearTimeout(timer)
      if (pending) void main.cancelIosWorkspace(pending).catch(() => {})
    }
  }, [deviceKey, target, mode])
  function describe(point: Point) {
    const previous = points[points.indexOf(point) + 1]
    // A resume breaks the curve even if the user paused for less than five seconds.
    return previous && point.time - previous.time > 5000 ? t('processSampleGap') : ''
  }
  return <section data-ios-performance="" aria-label={t('processSampleTitle')}>
    <h2 ref={heading} tabIndex={-1}>{target.bundleId} · {t('iosToolsPid', { pid: target.pid })}</h2>
    <div className={Style.actions}>
      <span role="status">{t(mode === 'running' ? 'processSampleRunning' :
        mode === 'paused' ? 'processSamplePaused' : 'processSampleStopped')}</span>
      {mode !== 'stopped' && <>
        <button data-action={mode === 'running' ? 'pause' : 'resume'}
          onClick={() => setMode(mode === 'running' ? 'paused' : 'running')}>
          {t(mode === 'running' ? 'pause' : 'resume')}
        </button>
        <button data-action="stop" onClick={() => setMode('stopped')}>{t('processSampleStop')}</button>
      </>}
    </div>
    {error && <p role="alert">{samplingError(error)}</p>}
    {points.length > 0 && <Trends points={points} clock={clock} series={['memory']} describe={describe} />}
    <p>{t('iosSampleSource')}</p>
  </section>
})
