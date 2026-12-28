// SPDX-License-Identifier: MIT
import type { WorkflowTimeline } from 'common/automation/desktopWorkflow'
import { PerformanceHistory } from '../process/performanceHistory'

export function workflowTrend({ samples, steps }: WorkflowTimeline) {
  // Keep the entire bounded run. The live history only retains the latest
  // 120 points, but it can still derive each rate from its predecessor.
  const history = new PerformanceHistory()
  const readings = samples.map(({ time, end, sample }) => {
    history.append(Math.round((time + end) / 2), sample)
    return history.points[0]
  })
  const times = [...steps.flatMap(step => [step.start, step.end]), ...readings.map(p => p.time)]
  const start = times.length ? Math.min(...times) : 0
  const end = times.length ? Math.max(...times) : 0
  const position = (time: number) => end === start ? 50 : 100 * (time - start) / (end - start)
  const axis = readings.map(point => position(point.time))
  const nearest = (time: number) => readings.reduce((best, point, i) =>
    best < 0 || Math.abs(point.time - time) < Math.abs(readings[best].time - time) ? i : best, -1)
  return { start, position, axis, nearest, points: [...readings].reverse() }
}
