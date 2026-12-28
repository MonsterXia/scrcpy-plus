// SPDX-License-Identifier: MIT
import { verifyLayout, type LayoutCell, type LayoutReason, type LayoutSnapshot } from '../common/automation/layoutComparison'
import type { PhonePlatform } from '../common/automation/phone'
import { isRecord } from '../common/automation/protocol'
import { Recording } from '../common/automation/recording'
import type { ControlSelector } from '../common/automation/workflowProject'
import { contains } from './phoneHit'
import { phoneControlLayout, portableTarget, type ComparisonLookup, type PhoneLayout } from './phoneLayout'

const verify = (reason: LayoutReason) => ({ status: 'verify', reason } as const)

class PageLookup implements ComparisonLookup {
  readonly resources: ComparisonLookup['resources'] = new Map()
  readonly roles = new Set<string>()
  readonly labels = new Set<string>()
  readonly inputs = new Recording()

  constructor(readonly appId: string) {}

  // Even unselectable nodes can contradict a missing result. Use the same
  // transient input-echo filter as workflow repair for labels outside fields.
  observe(role: string, label: string, sensitive: boolean) {
    this.roles.add(role)
    if (!label) return
    if (sensitive) this.inputs.excludeInput(label)
    else this.labels.add(label)
  }
}

function control(
  layout: PhoneLayout,
  lookup: PageLookup,
  selector: ControlSelector | undefined,
  device: string,
): LayoutCell {
  if (!selector) return verify('unmapped')
  const { regions, hitboxes } = layout
  if (!regions || !hitboxes) return verify('unavailable')

  let node: PhoneLayout['controls'][number]
  if ('resourceId' in selector) {
    if (layout.platform !== 'android' || selector.resourceId.split(':')[0] !== lookup.appId) return verify('page')
    const target = lookup.resources.get(selector.resourceId)?.target
    if (typeof target === 'string') return verify(target)
    if (!target) return { status: 'missing' }
    node = target
  } else {
    // Match the full set of regions, including hidden, disabled and co-located
    // controls. A label from a static or synthetic node cannot prove absence.
    const { label, role } = selector
    const matches = regions.filter(item =>
      (label === undefined || (!item.synthetic && item.label === label)) &&
      (role === undefined || item.role === role))
    if (!matches.length) {
      if (label && lookup.inputs.echoesInput(label)) return verify('unsafe')
      if (label && (!layout.text.length || lookup.labels.has(label) || regions.some(item => item.label === label)))
        return verify('unavailable')
      if (!label && role && lookup.roles.has(role)) return verify('unavailable')
      return { status: 'missing' }
    }
    if (matches.length !== 1) return verify('ambiguous')
    node = matches[0]
  }
  if (node.sensitive) return verify('unsafe')
  if (!node.bounds || node.hidden || !node.enabled || !node.actionable) return verify('unavailable')
  const index = layout.controls.indexOf(node)
  if (index < 0 || node.duplicate || node.duplicateLabel) return verify('ambiguous')
  if (!node.synthetic && regions.some(item => item !== node && !item.synthetic &&
      item.role === node.role && item.label === node.label)) return verify('ambiguous')
  const [left, top, right, bottom] = node.bounds
  const point = { x: (left + right) / 2, y: (top + bottom) / 2 }
  if (hitboxes.some(bounds => bounds !== node.bounds && contains(bounds, point))) return verify('ambiguous')

  const x = point.x / layout.width, y = point.y / layout.height
  // IDs and types can identify an unnamed button. Never publish its fallback
  // accessibility identifier, a device serial or an arbitrary class name.
  if (node.synthetic) return { status: 'found', x, y }
  const target = portableTarget(layout, index, device)
  if (!target || lookup.inputs.echoesInput(target.label)) return verify('unsafe')
  const serial = device.replace(/^(?:android|ios):/, '').normalize('NFKC').toLowerCase()
  const name = target.label.normalize('NFKC').toLowerCase()
  if (name === serial || (serial.length >= 4 && name.includes(serial))) return verify('unsafe')
  return { status: 'found', label: target.label, x, y }
}

// Project only a transient, user-selected subset. Neither the parsed tree nor
// any device-provided error, resource ID or unselected text leaves this layer.
export function projectLayout(
  platform: PhonePlatform,
  appId: string,
  selectors: Map<string, ControlSelector | undefined>,
  anchor: string,
  result: unknown,
  device: string,
): LayoutSnapshot {
  const failed = (reason: LayoutReason) => verifyLayout(selectors.keys(), reason)
  if (!selectors.get(anchor) || !appId) return failed('unmapped')
  const lookup = new PageLookup(appId)
  for (const selector of selectors.values()) {
    if (selector && 'resourceId' in selector) lookup.resources.set(selector.resourceId, {})
  }
  try {
    if (isRecord(result) && isRecord(result.artifact) && result.artifact.truncated) return failed('truncated')
    const layout = phoneControlLayout(platform, result, lookup)
    if (layout.truncated) return failed('truncated')
    if (layout.width === layout.height || (platform === 'android' && layout.rotation === undefined))
      return failed('orientation')
    const page = control(layout, lookup, selectors.get(anchor), device)
    if (page.status !== 'found') return failed(page.status === 'verify' ? page.reason : 'page')
    return {
      orientation: layout.width > layout.height ? 'landscape' : 'portrait',
      cells: Object.fromEntries(Array.from(selectors, ([key, selector]) =>
        [key, key === anchor ? page : control(layout, lookup, selector, device)])),
    }
  } catch {
    return failed('unavailable')
  }
}
