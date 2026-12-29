// SPDX-License-Identifier: MIT
import type { WorkflowResponse } from 'common/automation/desktopWorkflow'

export type LogSnapshot = Exclude<WorkflowResponse['runLogs'], string | undefined>

// Log entry timestamps are on the device clock. The optional correction is
// entered by the user. Neither first arrival nor network latency calibrates it.
export function logWindow(data: LogSnapshot, correction: string, padding: number) {
  if (correction && !/^[+-]?\d{1,9}$/.test(correction)) return
  const shift = Number(correction)
  const start = data.start + shift - padding
  const end = data.end + shift + padding
  const rows = data.rows.filter(row => row.time >= start && row.time <= end)
  const traces = data.traces?.filter(trace => trace.time >= start && trace.time <= trace.end && trace.end <= end) ?? []
  return { start, end, rows, traces }
}
