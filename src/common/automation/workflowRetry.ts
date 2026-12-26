// SPDX-License-Identifier: MIT
import type { DeviceReport } from './workflow'
import { isRecord } from './protocol'

// A display name or a reused USB port cannot establish identity. Harmony
// targets additionally need the same live connection generation.
export function workflowIdentity(inventory: unknown, device: string) {
  if (!Array.isArray(inventory)) return
  const matches = inventory.filter((d) => isRecord(d) && d.key === device)
  if (matches.length !== 1) return
  const target = matches[0]
  if (target.state !== 'ready') return
  const { platform, transport, connectionId, connectionGeneration, model, brand } = target
  if (typeof connectionId !== 'string' || !connectionId.trim()) return
  if (platform === 'harmony') {
    if (device !== connectionId || !Number.isSafeInteger(connectionGeneration)) return
  } else {
    if (platform !== 'android' && platform !== 'ios') return
    if (transport !== 'usb' || device !== platform + ':' + connectionId) return
    if (platform === 'android' && /^(usb:|emulator-)|:\d+$/i.test(connectionId)) return
  }
  return JSON.stringify([platform, transport, connectionId, connectionGeneration, model, brand])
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
