// SPDX-License-Identifier: MIT
import type { RunTiming } from '../../common/automation/desktopWorkflow'
import type { WorkflowReport } from '../../common/automation/workflow'
import type { RewindFrameResult } from '../../common/runRewind'
import { invalid } from '../../common/automation/protocol'

export interface RewindLink {
  connection: string
  show: (at: number, signal: AbortSignal) => Promise<RewindFrameResult>
}
export type PinRewind = (device: string) => RewindLink | undefined

// Pin before the first action. A new mirror, document or opt-in cannot replace
// an expired clip. Acquisition confirms the actual connection independently.
export class RunRewinds {
  private readonly links = new Map<string, RewindLink>()
  private rows: { link?: RewindLink; times: Map<number, number | undefined>; expired: boolean }[] = []
  private open?: { row: number; index: number; controller: AbortController }

  constructor(private runId: number, devices: string[], pin?: PinRewind) {
    if (pin) for (const device of devices) {
      try {
        const link = pin(device)
        if (link) this.links.set(device, link)
      } catch { /* Optional media cannot prevent a workflow from running. */ }
    }
  }

  finish(report: WorkflowReport, timing: RunTiming, connections: ReadonlyMap<string, string>) {
    this.rows = report.results.map((device, row) => {
      const link = this.links.get(device.device)
      const expired = !!link && connections.get(device.device) !== link.connection
      const track = timing.rows[row]
      const times = new Map<number, number | undefined>()
      for (const step of device.steps) {
        const clock = track?.steps.find(item => item.index === step.index)
        const known = timing.runId === this.runId && clock?.actionStart !== undefined &&
          timing.start <= clock.start && clock.start <= clock.actionStart &&
          clock.actionStart <= clock.end && clock.end <= timing.end
        times.set(step.index, known ? clock.end : undefined)
      }
      return { times, link: expired ? undefined : link, expired }
    })
    this.links.clear()
  }

  clear() {
    this.open?.controller.abort()
    this.open = undefined
    this.rows = []
    this.links.clear()
  }

  async request({ runId, row, index, command }: Record<string, unknown>): Promise<RewindFrameResult> {
    if (command === 'close-run-rewind') {
      if (this.runId === runId && this.open && row === this.open.row && index === this.open.index) {
        this.open.controller.abort()
        this.open = undefined
      }
      return { status: 'off' }
    }
    if (runId !== this.runId || typeof row !== 'number' || !Number.isInteger(row) || typeof index !== 'number' ||
        !Number.isInteger(index) || !this.rows[row]?.times.has(index)) invalid()
    this.open?.controller.abort()
    this.open = undefined
    const { link, expired, times } = this.rows[row]
    const end = times.get(index)
    if (end === undefined) return { status: 'unknown' }
    if (!link) return { status: expired ? 'expired' : 'off' }
    const controller = new AbortController()
    this.open = { row, index, controller }
    try {
      const result = await link.show(end, controller.signal)
      return controller.signal.aborted ? { status: 'expired' } : result
    } catch {
      return { status: 'failed' }
    }
  }
}
