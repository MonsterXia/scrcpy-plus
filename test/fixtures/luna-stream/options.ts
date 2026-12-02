// SPDX-License-Identifier: MIT
import type Logcat from 'luna-logcat'
import type VirtualList from 'luna-virtual-list'
import PerformanceMonitor from 'luna-performance-monitor'

export function readOptions(
  chart: PerformanceMonitor,
  logs: Logcat,
  list: VirtualList,
) {
  const title: string = chart.getOption('title')
  const value: number = chart.getOption('data')()
  const tag: string | undefined = logs.getOption('filter')?.tag
  const follow: boolean | undefined = list.getOption('autoScroll')
  return { title, value, tag, follow }
}
export const formatted = (host: HTMLElement) =>
  new PerformanceMonitor(host, { title: 'Memory', data: () => '12.0' })
