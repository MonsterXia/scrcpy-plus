// SPDX-License-Identifier: MIT
import { AutomationFault, invalid, isRecord } from '../../common/automation/protocol'
import { bindWorkflowTarget, canRetryFailure, type WorkflowLogTarget } from '../../common/automation/workflowRetry'
import type { WorkflowRunInfo } from '../../common/automation/desktopWorkflow'
import type { WorkflowRun, WorkflowReport } from '../../common/automation/workflow'
import type { PhoneRequest } from '../../automation/phoneSession'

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
    const logTargets = new Map<string, WorkflowLogTarget>()
    const requestFor = (device: string): PhoneRequest => {
      const devices = (inventory: unknown) => isRecord(inventory) ? inventory.devices : undefined
      let initial: ReturnType<typeof bindWorkflowTarget>
      const changed = (): never => {
        identities.delete(device)
        throw new AutomationFault('NOT_FOUND', 'Workflow target changed')
      }
      const confirm = (inventory: unknown) => {
        logTargets.delete(device)
        identities.delete(device)
        if (!initial) return changed()
        initial.check(devices(inventory))
        if (initial.logTarget) logTargets.set(device, initial.logTarget)
        if (initial.status === 'stable') identities.set(device, initial.connection)
      }
      return async (operation, params, context) => {
        // A later step may follow a long wait. Check again immediately
        // before a retry sends input or launches an app by device key.
        const writing = operation.startsWith('input.') || operation === 'apps.start'
        if (retryOf !== undefined && writing) {
          identities.delete(device)
          confirm(await call('devices.list', {}, context))
        }
        const result = await call(operation, params, context).catch(error => {
          // The queue, adapter discovery or the transport can still reject
          // the original attachment after a successful devices.list.
          if (isRecord(error) && error.code === 'NOT_FOUND') {
            if (writing) identities.delete(device)
            logTargets.delete(device)
          }
          throw error
        })
        if (operation === 'devices.list') {
          // Project preflight checks discovery again after sessions.wait.
          // Recheck an acquired lease instead of rebinding it to a new target.
          if (logTargets.has(device)) {
            confirm(result)
            return result
          }
          initial = bindWorkflowTarget(devices(result), device)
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
    return { id, requestFor, finish, logTargets }
  }
}
