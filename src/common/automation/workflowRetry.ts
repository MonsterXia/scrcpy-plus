// SPDX-License-Identifier: MIT
import { isWorkflowEmulator } from './workflowEmulator'
import type { DeviceReport } from './workflow'
import { AutomationFault, isRecord } from './protocol'
import { deviceIdentityStatus } from '../deviceIdentity'
import type { ITarget } from '../types'

function connectionFields(target: ITarget) {
  const { platform, transport, connectionId, connectionGeneration, model, brand, androidAttachment } = target
  return [platform, transport, connectionId, connectionGeneration, model, brand, androidAttachment]
}

// A preview can include a one-off connection that is ineligible for a retry.
// Pin the exact selection without upgrading its identity or retry privileges.
export function variableTarget(inventory: unknown, device: string): string | undefined {
  if (!Array.isArray(inventory)) return
  const matches = inventory.filter(d => isRecord(d) && d.key === device)
  if (matches.length !== 1 || matches[0].state !== 'ready') return
  const [target] = matches
  return JSON.stringify([device, ...connectionFields(target), !!target.ambiguousIdentity, !!target.transientIdentity])
}

export interface WorkflowLogTarget {
  device: string
  platform: 'android' | 'harmony'
  generation: number
}

// A one-off selection can still be checked across lease acquisition even if
// its serial is unsuitable for reusing a previous report.
export function workflowConnection(inventory: unknown, device: string) {
  if (!Array.isArray(inventory)) return
  const matches = inventory.filter((d) => isRecord(d) && d.key === device)
  const target = matches[0]
  if (target?.state !== 'ready') return
  const { platform, transport, connectionId, connectionGeneration, androidAttachment } = target
  if (typeof connectionId !== 'string' || !connectionId.trim()) return
  if (isWorkflowEmulator(target)) {
    if (matches.length !== 1) return
    return { connection: JSON.stringify(connectionFields(target)), status: 'transient' as const,
      logTarget: undefined, platform: target.platform }
  }
  if (platform === 'harmony') {
    if (device !== connectionId || !Number.isSafeInteger(connectionGeneration)) return
  } else {
    if (platform !== 'android' && platform !== 'ios') return
    if (transport !== 'usb' || device !== platform + ':' + connectionId) return
  }
  let status = deviceIdentityStatus(target, matches)
  if (status === 'not-unique') return
  // Keep an attachment snapshot even for emulator-like serials. A one-off
  // selection must be rechecked, but it cannot authorize a later retry.
  if (platform === 'android' && status === 'stable' &&
      (/^emulator-/i.test(connectionId) || !Number.isSafeInteger(androidAttachment) || androidAttachment < 1))
    status = 'unstable'
  const connection = JSON.stringify(connectionFields(target))
  const generation = platform === 'android' ? androidAttachment : connectionGeneration
  const logTarget: WorkflowLogTarget | undefined = platform !== 'ios' && status !== 'conflict' &&
    typeof generation === 'number' && Number.isSafeInteger(generation) && generation > 0
    ? { device, platform, generation } : undefined
  return { connection, status, logTarget, platform }
}

// Capture immutable values, not an ITarget that a reconnect may update in place.
export function bindWorkflowTarget(inventory: unknown, device: string) {
  const initial = workflowConnection(inventory, device)
  if (!initial) return
  return {
    ...initial,
    check(targets: unknown) {
      const current = workflowConnection(targets, device)
      if (!current && Array.isArray(targets)) {
        const matches = targets.filter(item => isRecord(item) && item.key === device)
        if (matches.length === 1 && matches[0].state === 'unauthorized')
          throw new AutomationFault('UNAUTHORIZED', 'Authorize the selected phone')
      }
      if (current?.connection !== initial.connection || current.status !== initial.status)
        throw new AutomationFault('NOT_FOUND', 'Workflow target changed')
    },
  }
}

export function workflowIdentity(inventory: unknown, device: string) {
  const target = workflowConnection(inventory, device)
  if (target?.status === 'stable') return target.connection
}

// A saved group must never silently follow a key to another attachment.
// Android has its own physical attachment counter, even between ADB clients.
export function groupConnection(inventory: unknown, device: string) {
  if (!Array.isArray(inventory)) return
  const target = inventory.find(item => isRecord(item) && item.key === device)
  const generation = target?.connectionGeneration
  if (target?.platform !== 'android' && (!Number.isSafeInteger(generation) || generation < 1)) return
  return workflowIdentity(inventory, device)
}

export function canRetryFailure(row: DeviceReport) {
  const failure = row.steps.find((step) => !step.ok)
  return (
    !row.passed &&
    !row.cleanupFailed &&
    failure?.outcome === 'not-started' &&
    failure.code !== 'CANCELLED' &&
    failure.code !== 'OUTCOME_UNKNOWN'
  )
}
