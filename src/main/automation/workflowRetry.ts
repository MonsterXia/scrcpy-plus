// SPDX-License-Identifier: MIT
import { AutomationFault, invalid, isRecord } from '../../common/automation/protocol'
import { canRetryFailure, workflowConnection } from '../../common/automation/workflowRetry'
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
    const requestFor = (device: string): PhoneRequest => {
      const identify = (inventory: unknown) =>
        isRecord(inventory) ? workflowConnection(inventory.devices, device) : undefined
      let initial: ReturnType<typeof identify>
      const changed = (): never => {
        identities.delete(device)
        throw new AutomationFault('NOT_FOUND', 'Workflow target changed')
      }
      const confirm = (inventory: unknown) => {
        const current = identify(inventory)
        if (!initial || !current || current.connection !== initial.connection || current.status !== initial.status)
          return changed()
        if (current.status === 'stable') identities.set(device, current.connection)
      }
      return async (operation, params, context) => {
        // A later step may follow a long wait. Check again immediately
        // before a retry sends input or launches an app by device key.
        if (retryOf !== undefined && (operation.startsWith('input.') || operation === 'apps.start')) {
          identities.delete(device)
          confirm(await call('devices.list', {}, context))
        }
        const result = await call(operation, params, context)
        if (operation === 'devices.list') {
          initial = identify(result)
          if (retryOf !== undefined && (initial?.status !== 'stable' || initial.connection !== allowed.get(device)))
            changed()
        } else if (operation === 'sessions.wait' && initial) {
          // Session start performs its own discovery. Bind the first run
          // and retries to the same target on both sides of acquisition.
          confirm(await call('devices.list', {}, context))
        }
        return result
      }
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
    return { id, requestFor, finish }
  }
}
