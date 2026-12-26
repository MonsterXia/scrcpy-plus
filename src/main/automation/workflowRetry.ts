// SPDX-License-Identifier: MIT
import { AutomationFault, invalid, isRecord } from '../../common/automation/protocol'
import { canRetryFailure, workflowIdentity } from '../../common/automation/workflowRetry'
import type { WorkflowRunInfo } from '../../common/automation/desktopWorkflow'
import type { WorkflowRun, WorkflowReport } from '../../common/automation/workflow'
import type { PhoneRequest } from '../../mcp/phoneSession'

// Only the latest execution can authorize a retry. Retain neither variable
// bindings nor screen or hierarchy data. The renderer never supplies identity.
export class WorkflowRetry {
  private previous?: { info: WorkflowRunInfo; script: string }
  private sequence = 0

  clear() {
    this.previous = undefined
    this.sequence++
  }

  begin(run: WorkflowRun, retryOf: unknown, call: PhoneRequest) {
    const script = JSON.stringify(run.script)
    const previous = this.previous
    const allowed = new Map(previous?.info.eligible.map(({ device, identity }) => [device, identity]))
    if (
      retryOf !== undefined &&
      (!previous ||
        retryOf !== previous.info.id ||
        previous.script !== script ||
        run.devices.some((key) => !allowed.has(key)))
    )
      invalid('Run or device is no longer eligible')
    this.clear()
    const id = this.sequence
    const identities = new Map<string, string>()
    const requestFor =
      (device: string): PhoneRequest =>
      async (operation, params, context) => {
        const result = await call(operation, params, context)
        // Recheck discovery after the lease is acquired, before the first
        // step. Never prevent release, even after a mismatch or cancellation.
        if (operation === 'devices.list' || (retryOf !== undefined && operation === 'sessions.wait')) {
          identities.delete(device)
          const inventory = operation === 'devices.list' ? result : await call('devices.list', {}, context)
          const identity = isRecord(inventory) ? workflowIdentity(inventory.devices, device) : undefined
          if (retryOf !== undefined && identity !== allowed.get(device))
            throw new AutomationFault('NOT_FOUND', 'Retry target changed')
          if (identity) identities.set(device, identity)
        }
        return result
      }
    const finish = (report: WorkflowReport, cancelled: boolean): WorkflowRunInfo => {
      const eligible = report.results.flatMap((row) => {
        const identity = identities.get(row.device)
        return !cancelled && identity && canRetryFailure(row) ? [{ device: row.device, identity }] : []
      })
      const info = { id, ...(typeof retryOf === 'number' ? { retryOf } : {}), eligible }
      if (id === this.sequence) this.previous = { info, script }
      return info
    }
    return { requestFor, finish }
  }
}
