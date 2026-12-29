// SPDX-License-Identifier: MIT
import type { IgnoreRegion } from './checkpointBaseline'
import { isRecord } from './protocol'
import { projectKey } from './workflowProject'

const issues = ['missing', 'ambiguous', 'truncated', 'orientation', 'generation', 'unstable', 'unavailable', 'unmapped'] as const
export type AnchorIssue = typeof issues[number]
// Keep only project aliases with their projected rectangle or a reason.
// Layout text and selectors never accompany a checkpoint.
export type ControlAnchors = Record<string, IgnoreRegion | AnchorIssue>

const alias = new RegExp(projectKey.pattern)
export function validControlName(value: unknown): value is string {
  return typeof value === 'string' && alias.test(value)
}

export function anchorFor(anchors: ControlAnchors | undefined, control: string): AnchorIssue | IgnoreRegion {
  return anchors && Object.hasOwn(anchors, control) ? anchors[control] : 'unmapped'
}

type Bounds = Pick<IgnoreRegion, 'width' | 'height'>
export function validRect(r: Record<string, unknown>, bounds: Bounds) {
  const { x, y, width, height } = r
  return typeof x === 'number' && Number.isInteger(x) && x >= 0 &&
    typeof y === 'number' && Number.isInteger(y) && y >= 0 &&
    typeof width === 'number' && Number.isInteger(width) && width >= 1 && x + width <= bounds.width &&
    typeof height === 'number' && Number.isInteger(height) && height >= 1 && y + height <= bounds.height
}

export function sameRect(a: IgnoreRegion, b: IgnoreRegion) {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
}

// Local coordinates after alignment. Exclude pixels masked on either image.
export function alignedMasks(masks: IgnoreRegion[], baseline: IgnoreRegion, current: IgnoreRegion) {
  return [baseline, current].flatMap(box => masks.flatMap(mask => {
    const x = Math.max(0, mask.x - box.x)
    const y = Math.max(0, mask.y - box.y)
    const width = Math.min(box.width, mask.x + mask.width - box.x) - x
    const height = Math.min(box.height, mask.y + mask.height - box.y) - y
    return width > 0 && height > 0 ? [{ x, y, width, height }] : []
  }))
}

export function validAnchors(value: unknown, bounds: Bounds): value is ControlAnchors {
  return isRecord(value) && Object.keys(value).length <= 100 &&
    Object.entries(value).every(([key, rect]) => validControlName(key) &&
      (typeof rect === 'string' ? issues.some(issue => issue === rect) :
        isRecord(rect) && Object.keys(rect).length === 4 && validRect(rect, bounds)))
}
