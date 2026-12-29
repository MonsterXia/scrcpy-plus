// SPDX-License-Identifier: MIT
import type { PhonePlatform } from './phone'
import { variableNames, type WorkflowStep } from './workflow'
import { variableTarget } from './workflowRetry'
import { isRecord } from './protocol'

// A unique key alone cannot distinguish reconnects. Page recording always
// needs a physical connection generation, even for a one-off selection.
export function pageConnection(inventory: unknown, device: string) {
  const connection = variableTarget(inventory, device)
  if (!connection || !Array.isArray(inventory)) return
  const item = inventory.find(row => isRecord(row) && row.key === device)
  if (!item || item.ambiguousIdentity || item.transport === 'receiver' ||
      (item.platform === 'ios' && item.transport !== 'usb')) return
  const generation = item.platform === 'android' ? item.androidAttachment : item.connectionGeneration
  if (Number.isSafeInteger(generation) && generation > 0) return connection
}

// One request, one attachment. The grant is never part of a saved workflow.
export interface PageGrant {
  device: string
  connection: string
  platform: PhonePlatform
  app: string
}
export type PageSample = { key: string } | { missing: 'outside' | 'changed' | 'incomplete' | 'unavailable' }
export interface PagePair {
  before?: PageSample
  after?: PageSample
}
export interface PageEvent extends PagePair {
  index: number
  action: WorkflowStep['action']
  state: 'ok' | 'failed' | 'cancelled' | 'skipped' | 'recorded'
}
export interface PageTrace {
  source: 'workflow' | 'recording'
  app: string
  platform: PhonePlatform
  version: string
  runId?: number
  retryOf?: number
  events: PageEvent[]
}

// Version and step offsets in a manual trace must describe the exact script
// shown in the editor, including any renumbered variable placeholders.
export function appendRecording(steps: WorkflowStep[], captured: WorkflowStep[]) {
  const taken = new Set(variableNames(steps))
  let i = 0
  return [
    ...steps,
    ...captured.map((step) => {
      if (step.action !== 'type') return step
      let variable: string
      do {
        variable = 'input' + ++i
      } while (taken.has(variable))
      return { ...step, variable }
    }),
  ]
}
