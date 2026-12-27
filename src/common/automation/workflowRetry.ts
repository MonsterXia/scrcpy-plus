// SPDX-License-Identifier: MIT
import type { DeviceReport } from './workflow'
import { isRecord } from './protocol'
import { deviceIdentityStatus } from '../deviceIdentity'

// A one-off selection can still be checked across lease acquisition even if
// its serial is unsuitable for reusing a previous report.
export function workflowConnection(inventory: unknown, device: string) {
  if (!Array.isArray(inventory)) return
  const matches = inventory.filter((d) => isRecord(d) && d.key === device)
  const target = matches[0]
  if (target?.state !== 'ready') return
  const { platform, transport, connectionId, connectionGeneration, model, brand } = target
  if (typeof connectionId !== 'string' || !connectionId.trim()) return
  if (platform === 'harmony') {
    if (device !== connectionId || !Number.isSafeInteger(connectionGeneration)) return
  } else {
    if (platform !== 'android' && platform !== 'ios') return
    if (transport !== 'usb' || device !== platform + ':' + connectionId) return
    // The shared policy already excludes USB paths and host:port endpoints
    // from retries. Workflows also exclude non-numeric emulator names.
    if (platform === 'android' && /^emulator-/i.test(connectionId)) return
  }
  const status = deviceIdentityStatus(target, matches)
  if (status === 'not-unique') return
  const connection = JSON.stringify([platform, transport, connectionId, connectionGeneration, model, brand])
  return { connection, status }
}

export function workflowIdentity(inventory: unknown, device: string) {
  const target = workflowConnection(inventory, device)
  if (target?.status === 'stable') return target.connection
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
