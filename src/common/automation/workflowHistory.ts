// SPDX-License-Identifier: MIT
import type { SmokeEvidence } from './smoke'
import type { workflowVerdict } from './workflowVerdict'

export const smokeStates = ['passed', 'failed', 'unknown', 'completed', 'cancelled', 'skipped', 'unrun'] as const
export interface SmokeRecord extends SmokeEvidence {
  verdict: ReturnType<typeof workflowVerdict>
  steps: (typeof smokeStates)[number][]
}
export const historyLimits = [0, 20, 50, 100, 200] as const
export type HistoryLimit = (typeof historyLimits)[number]

export const outcomes = ['verified', 'executed', 'failed', 'cancelled', 'unrun'] as const
export type OutcomeCounts = Record<(typeof outcomes)[number], number>

export interface HistoryEntry extends OutcomeCounts {
  smoke?: SmokeRecord[]
  appDigest?: string
  id: number
  issueId?: string
  // A retry can outlive the original summary or start after retention was enabled.
  retryOf?: number | null
  version: string
  // A later library replacement is a hint only. The run still belongs to version.
  successor?: string
  startedAt: number
  elapsedMs: number
  steps: number
  assertions: boolean
  failuresWithoutChecks?: number
  failures: number[]
  skipped: number
}

export interface WorkflowHistory {
  limit: HistoryLimit
  entries: HistoryEntry[]
}

export type HistoryAttempts = 'all' | 'initial' | 'retry'

export function historyView(
  history: WorkflowHistory,
  version: string,
  since: number,
  attempts: HistoryAttempts,
) {
  const rows = history.entries.filter(entry =>
    (!version || entry.version === version) &&
    entry.startedAt >= since &&
    (attempts === 'all' || (entry.retryOf !== undefined) === (attempts === 'retry')),
  ).reverse()
  const total: OutcomeCounts = { verified: 0, executed: 0, failed: 0, cancelled: 0, unrun: 0 }
  let assessed = 0
  let peak = 0
  let skipped = 0
  for (const row of rows) {
    for (const key of outcomes) total[key] += row[key]
    skipped += row.skipped
    if (row.assertions) assessed += row.verified + row.failed - (row.failuresWithoutChecks ?? 0)
    peak = Math.max(peak, row.elapsedMs)
  }
  const rate = assessed ? Math.round(1000 * total.verified / assessed) / 10 : undefined
  return { rows, total, assessed, rate, peak, skipped }
}
