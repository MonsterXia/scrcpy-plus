// SPDX-License-Identifier: MIT
import { AutomationFault } from '../common/automation/protocol'
import { orientationOf, type RecordedAction } from '../common/automation/recording'
import type { Direction, WorkflowStep } from '../common/automation/workflow'
import type { ControlText } from '../common/automation/workflowProject'
import { center, projectedTap, type TapFrame } from './phoneHit'
import type { PhoneElement, PhoneLayout } from './phoneLayout'

export interface PhoneParams {
  device?: string
  id?: number
  x?: number
  y?: number
  image?: boolean
  direction?: string
  text?: string
  name?: string
  statusOnly?: boolean
}

interface Screen extends TapFrame {
  layout?: PhoneLayout
  elements: PhoneElement[]
}
export class StepFailure extends Error {
  constructor(readonly code: 'ASSERTION_FAILED' | 'AMBIGUOUS_TARGET' | 'SCREEN_CHANGED', message: string) {
    super(message)
  }
}

// Only pointer resolution can confirm a missing locator. A lost mirror or
// device can report the same NOT_FOUND code before the lookup happens.
export class MissingTapTarget extends AutomationFault {
  constructor(message: string) {
    super('NOT_FOUND', message)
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
  exactBundle?: boolean
  resourceId?: string
  selector?: ControlText
  key?: string
  gesture?: { toX: number; toY: number; durationMs: number } | { dx: number; dy: number }
}

function controlId(screen: Screen, layout: PhoneLayout, index: number) {
  const tap = projectedTap(layout, screen, index)
  if (tap === 'ambiguous') throw new StepFailure('AMBIGUOUS_TARGET', 'Another control overlaps the target')
  if (tap === 'unreachable' || !screen.elements[index])
    throw new AutomationFault('UNAVAILABLE', 'Cannot verify the control at this resolution')
  return screen.elements[index].id
}

// A project selector must be unique in the complete set of control regions.
// The numbered list omits hidden and disabled controls and coalesces bounds.
export function mappedRegions(layout: PhoneLayout, selector: ControlText) {
  return layout.regions?.filter(node =>
    (selector.label === undefined || (!node.synthetic && node.label === selector.label)) &&
    (selector.role === undefined || node.role === selector.role),
  )
}

export function mappedControlId(screen: Screen, selector: ControlText) {
  const { layout } = screen
  const matches = layout && mappedRegions(layout, selector)
  if (!layout || !matches || layout.truncated)
    throw new AutomationFault('UNAVAILABLE', 'Need a complete control hierarchy')
  if (!matches.length) throw new AutomationFault('NOT_FOUND', 'No matching control')
  const [node] = matches
  if (matches.length !== 1 || node.duplicate)
    throw new StepFailure('AMBIGUOUS_TARGET', 'More than one matching control')
  const index = layout.controls.indexOf(node)
  if (index < 0 || node.hidden || !node.enabled || !node.actionable)
    throw new AutomationFault('UNAVAILABLE', 'Control is not usable')
  return controlId(screen, layout, index)
}

export function pointerParams(
  step: Exclude<Extract<WorkflowStep, { action: 'tap' | 'swipe' | 'scroll' }>, { control: string }>,
  screen: Screen,
): StepParams {
  if ('direction' in step) return { direction: step.direction }
  if ('resourceId' in step) {
    const { layout } = screen
    if (!layout?.android || layout.android.id !== step.resourceId || layout.truncated)
      throw new AutomationFault('UNAVAILABLE', 'Need a complete Android hierarchy with screen rotation')
    const node = layout.android.target
    if (node === undefined) throw new MissingTapTarget('Android resource not found')
    if (node === 'ambiguous') throw new StepFailure('AMBIGUOUS_TARGET', 'Android resource is not unique')
    if (node === 'unavailable') throw new AutomationFault('UNAVAILABLE', 'Android resource is not usable')
    return { id: controlId(screen, layout, layout.controls.indexOf(node)), resourceId: step.resourceId }
  }
  if ('label' in step) {
    if (!screen.layout || screen.layout.truncated)
      throw new AutomationFault('UNAVAILABLE', 'Need a complete hierarchy to tap a unique label')
    const matches = screen.layout.controls.flatMap((node, i) =>
      !node.synthetic && node.label === step.label && (step.role === undefined || node.role === step.role)
        ? [i]
        : [],
    )
    if (!matches.length) throw new MissingTapTarget('No matching control')
    const node = screen.layout.controls[matches[0]]
    if (matches.length > 1 || node.duplicate || (!step.role && node.duplicateLabel))
      throw new StepFailure('AMBIGUOUS_TARGET', 'More than one matching control')
    return { id: controlId(screen, screen.layout, matches[0]) }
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
      const { x, y } = bounds ? center(bounds) : { x: p.x!, y: p.y! }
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
