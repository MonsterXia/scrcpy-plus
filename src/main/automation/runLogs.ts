// SPDX-License-Identifier: MIT
import { invalid } from '../../common/automation/protocol'
import type { RunTiming, WorkflowResponse } from '../../common/automation/desktopWorkflow'
import type { WorkflowReport, WorkflowStep } from '../../common/automation/workflow'
import type { WorkflowLogTarget } from '../../common/automation/workflowRetry'
import type { WorkflowProject } from '../../common/automation/workflowProject'
import type { LogScope, WorkflowLogSource } from './workflowExport'
import { failureApp, matchesProcess } from './workflowLogApp'

export interface RunLogBindings {
  timing: RunTiming
  targets: ReadonlyMap<string, WorkflowLogTarget>
}

// Store only host intervals, connection identities and the most recent scripted
// app up to each event. Raw logs stay in the existing viewer until requested.
export class RunLogIndex {
  private readonly rows: Map<number, LogScope>[]
  private selection?: { row: number; index: number; token?: string }

  constructor(private source: WorkflowLogSource, report: WorkflowReport, steps: WorkflowStep[],
    { timing, targets }: RunLogBindings, project?: WorkflowProject) {
    this.rows = report.results.map((device, row) => {
      const scopes = new Map<number, LogScope>()
      const target = targets.get(device.device)
      const track = timing.rows[row]
      if (!target || !track || track.cancelledInQueue) return scopes
      const clocks = new Map(track.steps.map(clock => [clock.index, clock]))
      for (const step of device.steps) {
        const clock = clocks.get(step.index)
        if (!clock || clock.actionStart === undefined || !(timing.start <= clock.start &&
            clock.start <= clock.actionStart && clock.actionStart <= clock.end && clock.end <= timing.end)) continue
        scopes.set(step.index, { target, start: clock.start, end: clock.end,
          application: failureApp(device, steps, target.platform, project, step.index) })
      }
      return scopes
    })
  }

  clear() { this.selection = undefined }

  current(row: number, index: number, token: unknown) {
    if (typeof token !== 'string' || !token) invalid()
    return this.selection?.row === row && this.selection.index === index &&
      this.selection.token === token && this.source.current(token, 'timeline')
  }

  async read(row: number, index: number): Promise<WorkflowResponse> {
    const scope = this.rows[row]?.get(index)
    this.clear()
    if (!scope) return { runLogs: 'unavailable' }
    const { target, application, start, end } = scope
    const request = { row, index }
    this.selection = request
    const snapshot = await this.source.read(target, 'timeline')
    if (this.selection !== request) return { runLogs: 'unavailable' }
    if (typeof snapshot === 'string') return { runLogs: snapshot }
    if (snapshot.source !== (target.platform === 'android' ? 'Logcat' : 'HiLog') ||
        !this.source.current(snapshot.token, 'timeline')) return { runLogs: 'unavailable' }
    this.selection = { row, index, token: snapshot.token }
    const traces = snapshot.traces?.filter(trace => matchesProcess(trace.processName, application))
    return { runLogs: { ...snapshot, traces, application, start, end } }
  }
}
