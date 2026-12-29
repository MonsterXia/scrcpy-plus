// SPDX-License-Identifier: MIT
import type { WorkflowCheckpoint } from '../../common/automation/desktopWorkflow'
import { invalid } from '../../common/automation/protocol'
import type { WorkflowRun } from '../../common/automation/workflow'
import { checkpointIdentity } from './checkpointBaselines'
import { scriptVersion } from './workflowHistory'

function stepIndex(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) invalid()
  return value
}

// Validate the entire request before starting a retry or discarding existing evidence.
export function checkpointSteps({ checkpoint, checkpoints }: Record<string, unknown>, length: number) {
  if (checkpoint === undefined && checkpoints === undefined) return []
  if (checkpoint !== undefined && checkpoints !== undefined) invalid()
  const steps = checkpoint === undefined ? checkpoints : [checkpoint]
  if (!Array.isArray(steps) || !steps.length || steps.length > length) invalid()
  const selected = new Set<number>()
  for (const item of steps) {
    const index = stepIndex(item)
    if (index > length || selected.has(index)) invalid()
    selected.add(index)
  }
  return [...selected].sort((a, b) => a - b)
}

export class RunCheckpoints {
  readonly groups = new Map<number, WorkflowCheckpoint & { script: string }>()
  private readonly single?: number

  constructor(readonly runId: number, run: WorkflowRun, indices: number[], legacy: boolean) {
    const script = scriptVersion(run.script)
    if (legacy) this.single = indices[0]
    for (const index of indices) {
      this.groups.set(index, {
        runId, index, script, identity: checkpointIdentity(run.script, index),
        frames: run.devices.map(device => ({ device, shot: { status: 'missed' } })),
      })
    }
  }

  // Never infer a step from the number of groups left after a dialog closed.
  get({ runId, checkpointIndex }: Record<string, unknown>) {
    const step = checkpointIndex === undefined ? this.single : stepIndex(checkpointIndex)
    return this.runId === runId && step !== undefined ? this.groups.get(step) : undefined
  }

  response() {
    const groups = Array.from(this.groups.values(), ({ runId, index, identity, frames }) =>
      ({ runId, index, identity, frames }))
    return this.single === undefined ? { checkpoints: groups } : { checkpoint: groups[0] }
  }
}

export function discardStep({ runId, checkpointIndex }: Record<string, unknown>) {
  if (!Number.isSafeInteger(runId)) invalid()
  return checkpointIndex === undefined ? undefined : stepIndex(checkpointIndex)
}
