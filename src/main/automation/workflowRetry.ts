// SPDX-License-Identifier: MIT
import { AutomationFault, invalid, isRecord, type AutomationContext } from '../../common/automation/protocol'
import { bindWorkflowTarget, canRetryFailure, groupConnection, variableTarget, type WorkflowLogTarget } from '../../common/automation/workflowRetry'
import type { WorkflowRunInfo } from '../../common/automation/desktopWorkflow'
import type { PhonePlatform } from '../../common/automation/phone'
import type { WorkflowRun, WorkflowReport } from '../../common/automation/workflow'
import type { PhoneRequest } from '../../automation/phoneSession'
import type { SmokePlan } from './deploymentSmoke'
import { pageConnection } from '../../common/automation/pageMap'
import type { WorkflowPages } from './workflowPages'

// Only the latest execution can authorize a retry. Retain neither variable
// bindings nor screen or hierarchy data. Only service discovery grants identity.
export class WorkflowRetry {
  private previous?: { info: WorkflowRunInfo; script: string; group: boolean; smoke?: SmokePlan }
  private sequence = 0

  clear() {
    this.previous = undefined
    this.sequence++
  }

  isSmokeRetry(retryOf: unknown) {
    return !!this.previous?.smoke && this.previous.info.id === retryOf
  }

  begin(run: WorkflowRun, retryOf: unknown, call: PhoneRequest, groupConnections?: unknown, variableTargets?: unknown,
    deployment?: SmokePlan, pages?: WorkflowPages) {
    const selected = new Map<string, string>()
    // Legacy single-group requests predate connection previews. Per-device
    // bindings must always be tied to the connections that were previewed.
    if (run.variablesByDevice || variableTargets !== undefined) {
      if (!Array.isArray(variableTargets) || variableTargets.length !== run.devices.length ||
          new Set(variableTargets).size !== run.devices.length) invalid()
      for (const [index, device] of run.devices.entries()) {
        const fingerprint = variableTargets[index]
        if (typeof fingerprint !== 'string' || !fingerprint) invalid()
        selected.set(device, fingerprint)
      }
    }
    if (pages) {
      if (selected.has(pages.device) && selected.get(pages.device) !== pages.grant.connection) invalid()
      selected.set(pages.device, pages.grant.connection)
    }
    if (groupConnections !== undefined && (!Array.isArray(groupConnections) ||
        groupConnections.length !== run.devices.length ||
        Array.from(groupConnections).some(c => typeof c !== 'string' || !c.trim() || c.length > 4096)))
      invalid('Invalid group selection')
    const expectedGroup: string[] | undefined = Array.isArray(groupConnections) ? [...groupConnections] : undefined
    const script = JSON.stringify(run.script)
    const previous = this.previous
    // A retry can be a subset of the original selection. Follow the previous
    // run's validated identities, never the current editor's checkboxes.
    const smoke = retryOf !== undefined ? previous?.smoke : deployment
    const group = !!smoke || !!expectedGroup || (retryOf !== undefined && !!previous?.group)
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
    const rewindConnections = new Map<string, string>()
    const platforms = new Map<string, PhonePlatform>()
    const bindings = new Map<string, NonNullable<ReturnType<typeof bindWorkflowTarget>>>()
    // Compare the whole selection before leasing any device. Both project
    // preflight and queued workers must retain the same service-side snapshot.
    const checkGroup = async (context: AutomationContext) => {
      if (!expectedGroup && !run.script.steps.some(step => step.action === 'open_link')) return
      const result = await call('devices.list', {}, context)
      const inventory = isRecord(result) ? result.devices : undefined
      for (const [i, device] of run.devices.entries()) {
        const binding = bindWorkflowTarget(inventory, device)
        if (!binding || (expectedGroup && groupConnection(inventory, device) !== expectedGroup[i]) ||
            (selected.has(device) && variableTarget(inventory, device) !== selected.get(device)))
          throw new AutomationFault('NOT_FOUND', 'Group connection changed')
        bindings.set(device, binding)
      }
    }
    const requestFor = (device: string): PhoneRequest => {
      const devices = (inventory: unknown) => isRecord(inventory) ? inventory.devices : undefined
      const expected = selected.get(device)
      const mapping = pages?.device === device
      const dispatch = mapping ? pages.watch(call) : call
      const selection = mapping ? pageConnection : variableTarget
      let initial = smoke ? bindWorkflowTarget(smoke.targets, device) : bindings.get(device)
      if (smoke && !initial) invalid()
      const revoke = () => {
        identities.delete(device)
        logTargets.delete(device)
        rewindConnections.delete(device)
      }
      const changed = (): never => {
        revoke()
        throw new AutomationFault('NOT_FOUND', 'Workflow target changed')
      }
      const check = (inventory: unknown) => {
        if (!initial && (retryOf !== undefined || !expected)) return changed()
        const targets = devices(inventory)
        try {
          initial?.check(targets)
          if (expected && selection(targets, device) !== expected) changed()
        } catch (error) {
          revoke()
          throw error
        }
        return initial
      }
      const confirm = async (context: AutomationContext) => {
        // Discovery itself can fail. Revoke both permissions before the
        // request, then grant them only after confirming the attachment.
        revoke()
        const target = check(await call('devices.list', {}, context))
        if (target?.logTarget) logTargets.set(device, target.logTarget)
        if (target && target.status !== 'conflict') rewindConnections.set(device, target.connection)
        if (target?.status === 'stable') identities.set(device, target.connection)
      }
      return async (operation, params, context) => {
        // The phone can reconnect after acquisition, including while a step
        // waits for a frame. Recheck the preview before sending each value.
        const writing = operation.startsWith('input.') || operation === 'apps.start' || operation === 'apps.link'
        if (writing && (mapping || retryOf !== undefined || group || (expected && (!initial || operation === 'input.text' || operation === 'apps.link'))))
          await confirm(context)
        const result = await dispatch(operation, params, context).catch(error => {
          // The queue, adapter discovery or the transport can still reject
          // the original attachment after a successful devices.list.
          if (operation === 'devices.list') revoke()
          else if (isRecord(error) && error.code === 'NOT_FOUND') {
            if (writing) identities.delete(device)
            logTargets.delete(device)
            rewindConnections.delete(device)
          }
          throw error
        })
        if (operation === 'devices.list') {
          // Platform discovery can precede the lease lookup. A second listing must
          // never replace the identity that authorized this run or grant a retry.
          if (initial) check(result)
          else {
            const targets = devices(result)
            // The session and project preflight report unavailable and unauthorized
            // devices. Reject a different or ambiguous ready target before leasing.
            if (expected && Array.isArray(targets) &&
                targets.some(d => isRecord(d) && d.key === device && d.state === 'ready') &&
                selection(targets, device) !== expected) changed()
            initial = bindWorkflowTarget(targets, device)
          }
          if (retryOf !== undefined && (initial?.status !== 'stable' || initial.connection !== allowed.get(device)))
            changed()
          if (mapping && initial && initial.platform !== pages.grant.platform) changed()
          if (initial) platforms.set(device, initial.platform)
        } else if (group && (operation === 'sessions.get' || operation === 'layout.dump' ||
          operation === 'apps.top' || operation === 'apps.list' || operation === 'apps.info')) {
          // A reused session and a by-key lookup can outlive the selected
          // attachment. Discard the observation before it can pass a check.
          await confirm(context)
        } else if (operation === 'sessions.wait' && (initial || expected)) {
          // Session start performs its own discovery. Bind the first run
          // and retries to the same target on both sides of acquisition.
          await confirm(context)
        }
        return result
      }
    }
    const finish = (report: WorkflowReport, cancelled: boolean): WorkflowRunInfo => {
      const eligible = report.results.flatMap((row) => {
        const identity = identities.get(row.device)
        return !cancelled && !row.smoke?.reason && identity && canRetryFailure(row) ? [{ device: row.device, identity }] : []
      })
      const info = { id, ...(typeof retryOf === 'number' ? { retryOf } : {}), eligible }
      if (id === this.sequence) this.previous = { info, script, group, smoke }
      return info
    }
    return { id, requestFor, finish, logTargets, rewindConnections, platforms, checkGroup, smoke }
  }
}
