// SPDX-License-Identifier: MIT
import { maxSteps, variableNames } from './workflow'
import type { Point, Workflow, WorkflowStep } from './workflow'

export function orientationOf(width: number, height: number): Point['orientation'] {
  return width > height ? 'landscape' : 'portrait'
}

export type RecordedAction = Exclude<WorkflowStep, { action: 'type' }> | 'type'
interface RecordingOptions {
  start: number
  end?: number
  mergeTyping?: boolean
  target?: { label: string; role: string }
}

// Retain eligible tap targets separately until the caller chooses how to save.
// Never store frames, transient IDs, typed text or device identifiers.
export class Recording {
  private steps: WorkflowStep[] = []
  private targets = new Map<number, { label: string; role: string }>()
  private last = 0
  private inputs = 0
  private typing = false
  private overflow = false

  get status() {
    return {
      count: this.steps.length,
      full: this.overflow,
      variables: variableNames(this.steps),
    }
  }
  add(step: RecordedAction, { start, end = start, mergeTyping = false, target }: RecordingOptions) {
    // Replay already spends time on the action. Only reproduce idle time
    // between release/acknowledgement and the start of the next action.
    const gap = Math.max(0, start - this.last)
    this.last = Math.max(start, end)
    if (mergeTyping && step === 'type' && this.typing && gap < 1500) return
    if (this.steps.length >= maxSteps) {
      this.overflow = true
      return
    }
    this.typing = step === 'type'
    const value: WorkflowStep = step === 'type' ? { action: 'type', variable: 'input' + ++this.inputs } : step
    if (value.action === 'tap' && 'x' in value && target)
      this.targets.set(this.steps.length, { label: target.label, role: target.role })
    const delayMs = this.steps.length && gap >= 300 ? Math.min(gap, 5000) : 0
    this.steps.push(delayMs ? { ...value, delayMs } : value)
  }
  snapshot(preferLabels = false): Workflow {
    return {
      version: 1,
      steps: this.steps.map((step, index) => {
        const target = preferLabels && this.targets.get(index)
        if (!target) return { ...step }
        const tap: WorkflowStep = { action: 'tap', ...target }
        if (step.delayMs !== undefined) tap.delayMs = step.delayMs
        return tap
      }),
    }
  }
}
