// SPDX-License-Identifier: MIT
import { createHmac, randomBytes } from 'node:crypto'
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

function normalize(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/[\s\p{C}]/gu, '')
}

// Retain eligible tap targets separately until the caller chooses how to save.
// Never store frames, transient IDs, typed text or device identifiers.
export class Recording {
  private steps: WorkflowStep[] = []
  private targets = new Map<number, { label: string; role: string }>()
  private readonly key = randomBytes(32)
  private readonly inputTags = new Map<number, Set<string>>()
  private suppressSuggestions = false
  private last = 0
  private inputs = 0
  private typing = false
  private overflow = false

  // Search suggestions and list rows can echo input outside the editable
  // field. Compare short prefixes using a fresh per-recording key so neither
  // input nor a reusable identifier goes into the script or candidate list.
  private tag(value: string) {
    return createHmac('sha256', this.key).update(value).digest('hex')
  }
  excludeInput(text: string) {
    if (this.suppressSuggestions) return
    // A multiline paste can appear as several independent rows in the UI.
    // Bound the work for large blocks and fall back to coordinates.
    const lines = text.split(/[\r\n\u2028\u2029]+/, 33)
    if (lines.length > 32) {
      this.targets.clear()
      this.suppressSuggestions = true
      return
    }
    this.excludePrefix(text)
    if (lines.length > 1) for (const line of lines) this.excludePrefix(line)
  }
  private excludePrefix(text: string) {
    const prefix = normalize(text).slice(0, 8)
    if (!prefix) return
    const tags = this.inputTags.get(prefix.length) ?? new Set<string>()
    const tag = this.tag(prefix)
    if (tags.has(tag)) return
    tags.add(tag)
    this.inputTags.set(prefix.length, tags)
    for (const [index, target] of this.targets)
      if (normalize(target.label).includes(prefix)) this.targets.delete(index)
  }
  private echoesInput(label: string) {
    if (this.suppressSuggestions) return true
    const value = normalize(label)
    for (const [length, tags] of this.inputTags)
      for (let i = 0; i <= value.length - length; i++)
        if (tags.has(this.tag(value.slice(i, i + length)))) return true
    return false
  }

  get suggestions() {
    return Array.from(this.targets, ([index, target]) => ({ index, ...target }))
  }
  // Explicit waits and app names can repeat input too. Silently removing
  // those steps would change the recorded test, so block handoff as a whole.
  get hasInputEcho() {
    return this.steps.some((step) =>
      ('text' in step && this.echoesInput(step.text)) ||
      ('name' in step && this.echoesInput(step.name)),
    )
  }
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
    if (value.action === 'tap' && 'x' in value && target && !this.echoesInput(target.label))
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
