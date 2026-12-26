// SPDX-License-Identifier: MIT
import { maxSteps, variableNames } from './workflow'
import type { Point, Workflow, WorkflowStep } from './workflow'

export function orientationOf(width: number, height: number): Point['orientation'] {
  return width > height ? 'landscape' : 'portrait'
}

export type RecordedAction = Exclude<WorkflowStep, { action: 'type' }> | 'type'
interface Timing {
  start: number
  end?: number
  mergeTyping?: boolean
}

// Keep timing and gestures, never frames, control labels, typed text or device
// identifiers. The only text in a recording comes from explicit wait/open steps.
export class Recording {
  private steps: WorkflowStep[] = []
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
  add(step: RecordedAction, { start, end = start, mergeTyping = false }: Timing) {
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
    const delayMs = this.steps.length && gap >= 300 ? Math.min(gap, 5000) : 0
    this.steps.push(delayMs ? { ...value, delayMs } : value)
  }
  snapshot(): Workflow {
    return { version: 1, steps: this.steps.map((s) => ({ ...s })) }
  }
}
