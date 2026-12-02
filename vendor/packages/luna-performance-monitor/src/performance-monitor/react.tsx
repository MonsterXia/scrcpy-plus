// SPDX-License-Identifier: MIT
import { useLayoutEffect, useRef } from 'react'
import PerformanceMonitor, { type IOptions } from './index.js'

export default function LunaPerformanceMonitor<
  Value extends number | string = number,
>(props: IOptions<Value>) {
  const host = useRef<HTMLDivElement>(null)
  const current = useRef<PerformanceMonitor<Value> | null>(null)
  const latest = useRef(props)
  useLayoutEffect(() => {
    const chart = new PerformanceMonitor(host.current!, latest.current)
    current.current = chart
    chart.start()
    return () => {
      current.current = null
      chart.destroy()
    }
  }, [])
  useLayoutEffect(() => {
    const previous = latest.current
    latest.current = props
    for (const key of [
      'title',
      'data',
      'height',
      'unit',
      'max',
      'color',
      'smooth',
      'theme',
    ] as const) {
      if (props[key] !== previous[key])
        current.current?.setOption(key, props[key])
    }
  })
  return <div ref={host} />
}
