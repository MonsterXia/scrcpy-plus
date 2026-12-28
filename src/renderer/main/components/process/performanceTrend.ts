// SPDX-License-Identifier: MIT
import type { Point } from './performanceHistory'

export const metrics = ['cpu', 'memory', 'fps'] as const
export type Metric = typeof metrics[number]
export const networkMetrics = [...metrics, 'rxRate', 'txRate'] as const

// Project the current window in acquisition order. A clock rollback breaks
// the line without moving later samples to the left of earlier ones.
export function timeAxis(points: Point[]) {
  let elapsed = 0
  const times = points.map(({ time }, index) => {
    if (index) elapsed += Math.max(0, time - points[index - 1].time)
    return elapsed
  })
  return times.map(time => elapsed ? 100 * time / elapsed : 50)
}

export function trend(points: Point[], axis: number[], metric: typeof networkMetrics[number]) {
  let peak: number | undefined
  for (const point of points) {
    const value = point[metric]
    if (value !== undefined && (peak === undefined || value > peak)) peak = value
  }
  let path = ''
  let connected = false
  const heights = points.map((point, i) => {
    const value = point[metric]
    if (value === undefined) {
      connected = false
      return
    }
    const y = 95 - 90 * value / (peak || 1)
    // A round zero-length subpath keeps isolated readings visible.
    path += connected && point.state !== 'gap' ? `L${axis[i]},${y}` : `M${axis[i]},${y}l0,0`
    connected = true
    return y
  })
  return { peak, heights, path }
}
