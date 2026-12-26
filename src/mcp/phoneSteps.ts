// SPDX-License-Identifier: MIT
import { AutomationFault } from '../common/automation/protocol'
import { orientationOf, type RecordedAction } from '../common/automation/recording'
import type { Direction, WorkflowStep } from '../common/automation/workflow'
import { uniqueCenter, type PhoneElement, type PhoneLayout } from './phoneLayout'
import type { PhoneParams } from './phoneTools'

interface Screen {
  width: number
  height: number
  layout?: PhoneLayout
  elements: PhoneElement[]
}
export class StepFailure extends Error {
  constructor(readonly code: 'ASSERTION_FAILED' | 'AMBIGUOUS_TARGET' | 'SCREEN_CHANGED', message: string) {
    super(message)
  }
}

export function matchesText(layout: PhoneLayout, text: string) {
  const needle = text.trim().toLowerCase()
  return layout.text.some((label) => label.toLowerCase().includes(needle))
}

export function assertText(layout: PhoneLayout, text: string, present: boolean) {
  const found = matchesText(layout, text)
  if (!found && (layout.truncated || !layout.text.length))
    throw new AutomationFault('UNAVAILABLE', 'Cannot verify text in an empty or incomplete UI hierarchy')
  if (found !== present)
    throw new StepFailure('ASSERTION_FAILED', present ? 'Expected text missing' : 'Unexpected text visible')
}

export interface StepParams extends PhoneParams {
  resourceId?: string
  key?: string
  gesture?: { toX: number; toY: number; durationMs: number } | { dx: number; dy: number }
}
export function pointerParams(
  step: Extract<WorkflowStep, { action: 'tap' | 'swipe' | 'scroll' }>,
  screen: Screen,
): StepParams {
  if ('direction' in step) return { direction: step.direction }
  if ('resourceId' in step) {
    const { layout } = screen
    if (!layout?.android || layout.android.id !== step.resourceId || layout.truncated)
      throw new AutomationFault('UNAVAILABLE', 'Need a complete Android hierarchy with screen rotation')
    const node = layout.android.target
    if (node === undefined) throw new AutomationFault('NOT_FOUND', 'Android resource not found')
    if (node === 'ambiguous') throw new StepFailure('AMBIGUOUS_TARGET', 'Android resource is not unique')
    if (node === 'unavailable') throw new AutomationFault('UNAVAILABLE', 'Android resource is not usable')
    const index = layout.controls.indexOf(node)
    const element = screen.elements[index]
    if (!element) throw new AutomationFault('UNAVAILABLE', 'Android control is not actionable')
    if (!uniqueCenter(layout.controls, index) || !uniqueCenter(screen.elements, index))
      throw new StepFailure('AMBIGUOUS_TARGET', 'Another control overlaps the Android resource')
    // A very narrow target can disappear when mapped onto a downscaled stream.
    const [l, t, r, b] = element.bounds
    const x = (Math.floor((l + r) / 2) * layout.width) / screen.width
    const y = (Math.floor((t + b) / 2) * layout.height) / screen.height
    const [left, top, right, bottom] = node.bounds!
    if (x < left || x >= right || y < top || y >= bottom)
      throw new AutomationFault('UNAVAILABLE', 'Android control cannot be reached at this resolution')
    return { id: element.id, resourceId: step.resourceId }
  }
  if ('label' in step) {
    if (!screen.layout || screen.layout.truncated)
      throw new AutomationFault('UNAVAILABLE', 'Need a complete hierarchy to tap a unique label')
    const matches = screen.layout.controls.flatMap((node, i) =>
      !node.synthetic && node.label === step.label && (step.role === undefined || node.role === step.role)
        ? [i]
        : [],
    )
    if (!matches.length) throw new AutomationFault('NOT_FOUND', 'No matching control')
    const node = screen.layout.controls[matches[0]]
    if (
      matches.length > 1 ||
      node.duplicate ||
      (!step.role && node.duplicateLabel) ||
      !uniqueCenter(screen.layout.controls, matches[0]) ||
      !uniqueCenter(screen.elements, matches[0])
    )
      throw new StepFailure('AMBIGUOUS_TARGET', 'More than one matching control')
    return { id: screen.elements[matches[0]].id }
  }
  const { width, height } = screen
  if (step.orientation && step.orientation !== orientationOf(width, height))
    throw new StepFailure('SCREEN_CHANGED', 'Screen orientation differs from the recording')
  const pixel = (n: number, size: number) => Math.min(size - 1, Math.floor(n * size))
  const point = { x: pixel(step.x, width), y: pixel(step.y, height) }
  if (step.action === 'tap') return point
  if (step.action === 'scroll') return { ...point, gesture: { dx: step.dx, dy: step.dy } }
  return {
    ...point,
    gesture: {
      toX: pixel(step.toX, width),
      toY: pixel(step.toY, height),
      durationMs: step.durationMs,
    },
  }
}

export function recordedAction(name: string, p: PhoneParams, previous?: Screen): RecordedAction | undefined {
  switch (name) {
    case 'phone_tap': {
      if (!previous) return
      const { width, height, elements } = previous
      const bounds = elements.find((e) => e.id === p.id)?.bounds
      const x = bounds ? Math.floor((bounds[0] + bounds[2]) / 2) : p.x!
      const y = bounds ? Math.floor((bounds[1] + bounds[3]) / 2) : p.y!
      return {
        action: 'tap',
        x: (x + 0.5) / width,
        y: (y + 0.5) / height,
        orientation: orientationOf(width, height),
      }
    }
    case 'phone_swipe':
      return { action: 'swipe', direction: p.direction as Direction }
    case 'phone_type':
      return 'type'
    case 'phone_wait':
      return { action: 'wait', text: p.text! }
    case 'phone_back':
      return { action: 'back' }
    case 'phone_home':
      return { action: 'home' }
    case 'phone_open_app':
      return { action: 'open_app', name: p.name! }
  }
}
