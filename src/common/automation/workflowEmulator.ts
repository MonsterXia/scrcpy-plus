// SPDX-License-Identifier: MIT
import type { ITarget } from '../types'

// The console number labels an instance, but can be reused. Only discovery
// can mint a selection for the lifetime of one continuously watched transport.
export function workflowEmulatorSerial(key: unknown) {
  if (typeof key !== 'string') return
  const match = /^android:emulator:(emulator-([1-9]\d{0,4}))@[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.exec(key)
  if (match && Number(match[2]) <= 65535) return match[1]
}

type WorkflowEmulator = Extract<ITarget, { platform: 'android' }> & {
  transport: 'emulator'
  connectionId: string
  androidAttachment: number
  workflowKey: string
}

export function selectWorkflowEmulator(target: ITarget) {
  if (target.platform !== 'android' || target.transport !== 'emulator' || !target.workflowKey ||
      target.key !== 'android:emulator:' + target.connectionId) return
  const selected = { ...target, key: target.workflowKey, source: 'emulator' as const }
  if (isWorkflowEmulator(selected)) return selected
}

export function isWorkflowEmulator(value: unknown): value is WorkflowEmulator {
  const target = value as Partial<WorkflowEmulator> | null
  return target?.platform === 'android' && target.transport === 'emulator' && target.state === 'ready' &&
    !!target.transientIdentity && !target.ambiguousIdentity && !!target.connectionId &&
    target.key === target.workflowKey && workflowEmulatorSerial(target.key) === target.connectionId &&
    Number.isSafeInteger(target.androidAttachment) && target.androidAttachment! > 0
}
