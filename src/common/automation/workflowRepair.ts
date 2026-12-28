// SPDX-License-Identifier: MIT
import { isRecord } from './protocol'
import type { DeviceReport, Workflow } from './workflow'

export type RepairTarget = { label: string; role?: string } | { resourceId: string }
export interface RepairChoice {
  id: string
  label: string
  role: string
}
export interface RepairPreview {
  index: number
  expiresAt: number
  original: RepairTarget
  choices: RepairChoice[]
}

// Do not offer repairs for a write with an uncertain result, a coordinate
// failure or multiple matching controls. Step numbers are one-based.
export function missingLocator(row: DeviceReport, script: Workflow) {
  const failed = row.steps.find((entry) => !entry.ok)
  if (row.passed || row.cleanupFailed || failed?.code !== 'NOT_FOUND' ||
      failed.outcome !== 'not-started' || failed.action !== 'tap') return
  const { index } = failed
  const step = script.steps[index - 1]
  if (step?.action !== 'tap') return
  if ('resourceId' in step) return { index, original: { resourceId: step.resourceId } }
  if ('label' in step)
    return { index, original: { label: step.label, ...(step.role && { role: step.role }) } }
}

function selected(preview: RepairPreview, ids: readonly string[]) {
  if (!ids.length || ids.length > 5) return
  const choices = preview.choices.filter((choice) => ids.includes(choice.id))
  if (choices.length === ids.length) return choices
}

// The user chooses what to copy. Never spread an observation or a workflow
// into the request. IDs identify a choice only within this preview.
export function repairRequest(preview: RepairPreview, ids: readonly string[], task: string) {
  const choices = selected(preview, ids)
  if (!choices) return ''
  const target = preview.original
  return JSON.stringify({
    task,
    original: 'label' in target
      ? { label: target.label, role: target.role }
      : { resourceId: target.resourceId },
    choices: choices.map(({ id, label, role }) => ({ id, label, role })),
  }, null, 2)
}

// Replies cannot replace a locator, introduce steps, or carry execution options.
export function readRepairReply(text: string, preview: RepairPreview, ids: readonly string[]) {
  if (text.length > 1024) return
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return
  }
  if (!isRecord(value) || Object.keys(value).some(key => key !== 'id' && key !== 'reason')) return
  const { id, reason } = value
  if (typeof reason !== 'string' || !reason.trim() || reason.length > 240 || /\p{C}/u.test(reason)) return
  const choice = selected(preview, ids)?.find((item) => item.id === id)
  if (choice) return { choice, reason: reason.trim() }
}
