// SPDX-License-Identifier: MIT
import { baselineMatch } from 'common/automation/checkpointBaseline'
import type { WorkflowCheckpoint, WorkflowCommand, WorkflowResponse } from 'common/automation/desktopWorkflow'
import type { SuiteSelection } from 'common/automation/environmentSuite'
import { visualSummary } from 'common/automation/visualLabels'
import { renderDifference } from './visualDiff'

export type SuiteVisual = SuiteSelection & {
  status: 'missing' | 'unavailable' | 'passed' | 'different'
  changed?: number
  total?: number
}

export async function suiteComparison(
  selection: SuiteSelection[],
  devices: string[],
  runId: number,
  checkpoints: WorkflowCheckpoint[],
  request: (command: WorkflowCommand) => Promise<WorkflowResponse>,
  signal: AbortSignal,
): Promise<SuiteVisual[]> {
  async function compare(entry: SuiteSelection): Promise<SuiteVisual> {
    const { id, revision, index, device, platform } = entry
    if (id === undefined && revision === undefined) return { ...entry, status: 'missing' }
    const unavailable: SuiteVisual = { ...entry, status: 'unavailable' }
    if (!id || !revision) return unavailable

    const groups = checkpoints.filter(group => group.runId === runId && group.index === index)
    const frame = devices.indexOf(device)
    if (groups.length !== 1 || frame < 0 || frame !== devices.lastIndexOf(device)) return unavailable
    const [group] = groups
    const row = group.frames[frame]
    if (row?.device !== device || row.platform !== platform || row.shot.status !== 'captured') return unavailable

    const { baseline, error } = await request({ command: 'baseline-read', id })
    signal.throwIfAborted()
    if (error || !baseline || baseline.id !== id || baseline.revision !== revision ||
        baselineMatch(baseline.info, group, frame) !== 'compatible') return unavailable

    const { width, height, regions, critical } = baseline.info
    const canvas = document.createElement('canvas')
    try {
      const counts = await renderDifference(canvas, baseline.png, row.shot.png, width, height, signal,
        { regions, critical, currentAnchors: row.anchors })
      const { status, complete } = visualSummary(counts, '0', critical, false, false, row.anchors)
      if (!complete || status === 'unavailable') return unavailable
      return { ...entry, status: status === 'pass' ? 'passed' : 'different', changed: counts.changed, total: counts.total }
    } finally {
      canvas.width = canvas.height = 0
    }
  }

  // Decode one pair at a time. An unreadable image affects only that pair.
  const results: SuiteVisual[] = []
  signal.throwIfAborted()
  for (const entry of selection) {
    try {
      results.push(await compare(entry))
    } catch {
      results.push({ ...entry, status: 'unavailable' })
    }
    signal.throwIfAborted()
  }
  return results
}
