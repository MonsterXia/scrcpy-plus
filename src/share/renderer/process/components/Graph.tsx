// SPDX-License-Identifier: MIT
import PerformanceMonitor from '@scrcpy-plus/ui-performance-monitor/react'
import { observer } from 'mobx-react-lite'
import { useEffect, useRef, useState } from 'react'
import { colorPrimary, colorSuccess } from 'common/theme'
import { t } from '../../../common/i18n'
import store from '../store'
import style from './Graph.module.scss'

export default observer(function Graph() {
  const values = useRef({ cpu: 0, memory: 0 })
  const [hasSample, setHasSample] = useState(false)
  const [failed, setFailed] = useState(false)
  const retry = useRef<() => void>(() => {})
  useEffect(() => {
    let mounted = true
    let pending = false
    let timer: ReturnType<typeof setTimeout>
    async function sample() {
      if (!mounted || pending) return
      pending = true
      clearTimeout(timer)
      try {
        const next = await main.getCpuAndMem()
        if (mounted) {
          values.current = {
            cpu: Number(next.cpu.toFixed(1)),
            memory: Number((next.memory / (1024 * 1024)).toFixed(2)),
          }
          setHasSample(true)
          setFailed(false)
        }
      } catch {
        if (mounted) setFailed(true)
      } finally {
        pending = false
        if (mounted) timer = setTimeout(sample, 2000)
      }
    }
    retry.current = sample
    void sample()
    return () => { mounted = false; clearTimeout(timer) }
  }, [])

  return <section aria-label={t('toolMetrics')} className={style.graph}>
    {!hasSample && !failed && <div role="status">{t('toolLoading')}</div>}
    {hasSample && <>
      <PerformanceMonitor title="CPU" unit="%" theme={store.theme} height={46} max={100}
        color={colorPrimary} data={() => values.current.cpu} />
      <PerformanceMonitor title={t('memory')} unit="GB" theme={store.theme} height={46}
        color={colorSuccess} data={() => values.current.memory} />
    </>}
    {failed && <div role="alert" className={style.error}>
      {t('toolMetricsError')} <button type="button" onClick={() => retry.current()}>{t('retry')}</button>
    </div>}
  </section>
})
