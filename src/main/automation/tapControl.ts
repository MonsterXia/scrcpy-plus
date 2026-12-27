// SPDX-License-Identifier: MIT
import type { TapCandidate, TapPoint } from '../../common/automation/tapGroup'
import { portableTarget, type PhoneLayout } from '../../automation/phoneLayout'
import { contains, layoutPoint, projectedTap, type TapFrame } from '../../automation/phoneHit'

interface Screen {
  layout: PhoneLayout
  frame: TapFrame
}

// The primary is picked on the observed frame. Followers can only be queried
// by that selector, never by a projected point on a different device.
export function matchControl(screen: Screen, key: string, target: TapPoint | TapCandidate) {
  const { layout, frame } = screen
  const { regions } = layout
  if (!regions) return 'ineligible'
  const hits = (point: TapPoint) => regions.filter(n => !n.hidden && n.bounds && contains(n.bounds, point))
  const named = (label: string) => regions.filter(n => n.label === label)
  const matches = 'label' in target ? named(target.label) : hits(layoutPoint(target, layout, frame))
  if (!matches.length)
    return 'label' in target && layout.text.includes(target.label) ? 'ineligible' : 'missing'
  const [node] = matches
  if (matches.length !== 1 || node.duplicate || node.duplicateLabel ||
    (node.label && named(node.label).length !== 1)) return 'ambiguous'
  if (!node.bounds || node.hidden || !node.enabled || !node.actionable ||
      ('role' in target && node.role !== target.role)) return 'ineligible'

  const index = layout.controls.indexOf(node)
  const candidate = portableTarget(layout, index, key)
  if (!candidate) return 'ineligible'
  const tap = projectedTap(layout, frame, index, 'sync')
  if (tap === 'unreachable') return 'ineligible'
  if (tap === 'ambiguous') return 'ambiguous'
  return { candidate, ...tap }
}
