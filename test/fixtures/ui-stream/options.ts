// SPDX-License-Identifier: MIT
import type LogViewer from '@scrcpy-plus/ui-log-viewer'
import type VirtualList from '@scrcpy-plus/ui-virtual-list'
import PerformanceMonitor from '@scrcpy-plus/ui-performance-monitor'

export function readOptions(
  chart: PerformanceMonitor,
  logs: LogViewer,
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
