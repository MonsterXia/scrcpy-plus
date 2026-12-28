// SPDX-License-Identifier: MIT
import type { ReportAction, ReportHistory } from 'common/problemReport'
import { desktopAccess, parseStep, parseWorkflow, type WorkflowStep } from 'common/automation/workflow'

// Only coordinates and scroll deltas are transferable. In particular the event
// timestamp is neither a gesture duration nor a reliable delay between actions.
type Field = 'x' | 'y' | 'toX' | 'toY' | 'dx' | 'dy' | 'durationMs' | 'orientation' | 'key' | 'ms' | 'gesture'
type Values = Partial<Record<Field, string>>
export type DraftRow = {
  source?: number
  kind: ReportAction['kind'] | 'pause'
  values: Values
}

export function initialRows(history: ReportHistory, indices: number[]): DraftRow[] {
  return indices.map(source => ({ source, kind: history.steps[source - 1].kind, values: {} }))
}

export function confirmedGeometry(action?: ReportAction) {
  const { geometry: g, kind } = action ?? {}
  if (!g || !Array.from(g).every(Number.isFinite)) return
  if (kind === 'scroll') {
    if (g.length === 2 && g.every(n => Math.abs(n) <= 1) && (g[0] || g[1])) return { dx: g[0], dy: g[1] }
    return
  }
  if (!g.every(n => n >= 0 && n <= 100)) return
  // Percentages are recorded to one decimal place.
  const [x, y, toX, toY] = g.map(n => Math.round(n * 10) / 1000)
  if ((kind === 'tap' || kind === 'gesture') && g.length === 2) return { x, y }
  if (kind === 'swipe' && g.length === 4 && (x !== toX || y !== toY)) return { x, y, toX, toY }
}

function numeric(value?: string) {
  return value?.trim() ? Number(value) : NaN
}

function draftStep(row: DraftRow, source: ReportAction | undefined, input: number): WorkflowStep | undefined {
  const { kind, values: v } = row
  if (source && kind !== source.kind) return
  switch (kind) {
    case 'home':
    case 'back':
      return { action: kind }
    case 'input':
      return { action: 'type', variable: 'input' + input }
    case 'power':
    case 'volumeUp':
    case 'volumeDown':
      return
  }
  try {
    if (kind === 'keys') return parseStep({ action: 'key', key: v.key }, desktopAccess)
    if (kind === 'pause') return parseStep({ action: 'pause', ms: numeric(v.ms) }, desktopAccess)
    const fixed = confirmedGeometry(source)
    const point = { action: kind, orientation: v.orientation, x: numeric(v.x), y: numeric(v.y) }
    if (kind === 'gesture') {
      const start = { ...point, ...fixed }
      if (v.gesture === 'tap') return parseStep({ ...start, action: 'tap' }, desktopAccess)
      if (v.gesture !== 'hold') return
      return parseStep({ ...start, action: 'swipe', toX: start.x, toY: start.y, durationMs: numeric(v.durationMs) }, desktopAccess)
    }
    if (kind === 'tap') return parseStep({ ...point, ...fixed }, desktopAccess)
    if (kind === 'scroll') {
      return parseStep({ ...point, dx: numeric(v.dx), dy: numeric(v.dy), ...fixed }, desktopAccess)
    }
    const swipe = { ...point, toX: numeric(v.toX), toY: numeric(v.toY), durationMs: numeric(v.durationMs), ...fixed }
    if (swipe.x === swipe.toX && swipe.y === swipe.toY) return
    return parseStep(swipe, desktopAccess)
  } catch {
    // Partial edits stay visible but cannot be serialized.
    return
  }
}

export function reviewRows(history: ReportHistory, rows: DraftRow[]) {
  let input = 0
  return rows.map(row => {
    const source = row.source === undefined ? undefined : history.steps[row.source - 1]
    return draftStep(row, source, row.kind === 'input' ? ++input : input)
  })
}

export function mirrorScript(history: ReportHistory, indices: number[], issueId: string, rows: DraftRow[]) {
  const selected = rows.flatMap(row => row.source === undefined ? [] : [row.source])
  if (selected.length !== indices.length || selected.some((index, i) => index !== indices[i])) return
  const steps = reviewRows(history, rows)
  if (!steps.every(Boolean)) return
  return parseWorkflow({
    version: 1,
    reproduction: {
      issueId, platform: history.platform ?? 'unknown', total: history.steps.length, indices, uncertain: true,
    },
    steps,
  })
}
