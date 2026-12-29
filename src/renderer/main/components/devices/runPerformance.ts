// SPDX-License-Identifier: MIT
import type { WorkflowTimeline } from 'common/automation/desktopWorkflow'
import { PerformanceHistory, type Point } from '../process/performanceHistory'
import type { RunEvent, TimeSpan } from './runAxis'

export function runSeries(rows: WorkflowTimeline[], runId: number, device: string) {
  const matches = rows.filter(item => item.runId === runId && item.device === device)
  return matches.length === 1 ? matches[0] : undefined
}

// Keep the joint desktop clock even for a device that started late or stopped
// early. Never extend an event across a delay between steps to absorb a peak.
export function sampleTrack(row: WorkflowTimeline, events: RunEvent[], run: TimeSpan) {
  const steps = new Map(row.steps.map(step => [step.index, step]))
  const spans = events.map(event => {
    if (!event.step || 'reason' in event.step || !event.span) return
    const step = steps.get(event.step.index)
    if (step?.start === event.span.start && step.end === event.span.end) return event.span
  })
  const history = new PerformanceHistory()
  const points: Point[] = []
  let invalid = false
  let previous = run.start
  for (const { time, end, sample } of row.samples) {
    if (!Number.isSafeInteger(time) || !Number.isSafeInteger(end) || time < previous || end < time || end > run.end) {
      invalid = true
      break
    }
    previous = end
    const stopped = history.append(time + Math.round((end - time) / 2), sample)
    points.push(history.points[0])
    if (stopped) break
  }
  const position = (time: number) => run.start === run.end ? 50 : 100 * (time - run.start) / (run.end - run.start)
  const axis = points.map(point => position(point.time))
  const links = points.map(({ time }) => {
    // With millisecond timestamps a shared boundary can belong to two
    // adjacent steps. A user may inspect it, but it has no unique owner.
    const hits = spans.flatMap((span, i) => span && span.start <= time && time <= span.end ? [i] : [])
    return hits.length === 1 ? hits[0] : undefined
  })
  function event(i: number) {
    const point = points[i]
    if (point?.memory !== undefined || point?.cpu !== undefined || point?.fps !== undefined) return links[i]
  }
  function cursor(index: number) {
    const measured = links.findLastIndex((owner, i) => owner === index && event(i) === index)
    return measured < 0 ? links.lastIndexOf(index) : measured
  }
  return { points: [...points].reverse(), axis, event, cursor, spans, position, invalid }
}
