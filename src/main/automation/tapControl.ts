// SPDX-License-Identifier: MIT
import type { TapCandidate, TapPoint } from '../../common/automation/tapGroup'
import { recordableTarget, type PhoneLayout } from '../../mcp/phoneLayout'
import type { PhonePlatform } from '../../common/automation/mcp'

interface Screen {
  layout: PhoneLayout
  frame: { width: number; height: number }
  platform: PhonePlatform
}

// The primary is picked on the observed frame. Followers can only be queried
// by that selector, never by a projected point on a different device.
export function matchControl(screen: Screen, key: string, target: TapPoint | TapCandidate) {
  const { layout, frame, platform } = screen
  const { regions, width, height } = layout
  if (!regions) return 'ineligible'
  const sx = frame.width / width, sy = frame.height / height
  const hits = (x: number, y: number) => regions.filter(n => !n.hidden && n.bounds &&
    n.bounds[0] <= x && n.bounds[1] <= y && x < n.bounds[2] && y < n.bounds[3])
  const named = (label: string) => regions.filter(n => n.label === label)
  const matches = 'label' in target ? named(target.label) : hits(target.x / sx, target.y / sy)
  if (!matches.length)
    return 'label' in target && layout.text.includes(target.label) ? 'ineligible' : 'missing'
  const [node] = matches
  if (matches.length !== 1 || node.duplicate || node.duplicateLabel ||
    (node.label && named(node.label).length !== 1)) return 'ambiguous'
  if (!node.bounds || node.hidden || !node.enabled || !node.actionable ||
      ('role' in target && node.role !== target.role)) return 'ineligible'

  const [left, top, right, bottom] = node.bounds
  const point = { x: Math.floor((left + right) / 2), y: Math.floor((top + bottom) / 2) }
  const unique = (x: number, y: number) => {
    const found = hits(x, y)
    return found.length === 1 && found[0] === node
  }
  if (!unique(point.x, point.y)) return 'ambiguous'
  const index = layout.controls.indexOf(node)
  const candidate = recordableTarget(layout, index, key)
  if (!candidate) return 'ineligible'
  const position = { x: point.x * sx, y: point.y * sy }
  // scrcpy rounds to a video pixel before converting to the touch display.
  if (platform === 'android' &&
      !unique(Math.round(position.x) / sx, Math.round(position.y) / sy)) return 'ambiguous'
  return { candidate, point, position }
}
