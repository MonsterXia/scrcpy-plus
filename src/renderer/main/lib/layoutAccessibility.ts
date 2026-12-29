// SPDX-License-Identifier: MIT
import type { Document, Element } from '@xmldom/xmldom'
import { layoutNodes, type Box, type LayoutIssue, type LayoutNode } from './layoutInspection'

type Platform = 'android' | 'harmony' | 'ios'

export interface AccessFinding {
  kind: 'small' | 'unknownSize' | 'missingName' | 'unknownName'
  element: Element
  box: Box
  size?: [number, number]
}

interface Measurement {
  threshold: number
  unit: 'dp' | 'vp' | 'pt'
  scale?: number
  basis: 'manual' | 'reported' | 'points' | 'unknown'
}

function measurement(doc: Document, platform: Platform, manual?: number): Measurement {
  // The iOS hierarchy and the inspection viewBox are both in screen points.
  if (platform === 'ios') return { threshold: 44, unit: 'pt', scale: 1, basis: 'points' }
  const android = platform === 'android'
  const unit = android ? 'dp' : 'vp'
  const raw = doc.documentElement?.getAttribute(android ? 'densityDpi' : 'densityPixels')?.trim()
  const value = manual ?? (raw && /^(?:\d+|\d*\.\d+)$/.test(raw) ? Number(raw) : NaN)
  const scale = android ? value / 160 : value
  if (!Number.isFinite(value) || (android && !Number.isInteger(value)) || scale < 0.25 || scale > 10)
    return { threshold: 48, unit, basis: 'unknown' }
  return { threshold: 48, unit, basis: manual === undefined ? 'reported' : 'manual', scale }
}

// The iOS adapter puts the WDA label in text. Its description may be only
// an identifier. Neither it nor a resource ID supplies an accessible name.
const nameFields = {
  android: ['content-desc'],
  harmony: ['accessibilityText', 'description'],
  ios: ['text'],
}
const icon = /^(?:Image|ImageView|Icon|SymbolGlyph)$/i

function targets(nodes: LayoutNode[], fields: string[]) {
  const owners = new Map<LayoutNode, LayoutNode>()
  const disabled = new Set<LayoutNode>()
  const named = new Set<LayoutNode>()
  const buttons = new Set<LayoutNode>()
  // Nodes are in document order. Associate a visible child with its closest
  // control only; a nested action can never lend its name to another action.
  for (const node of nodes) {
    const { parent, element, role } = node
    if (node.sensitive || (parent && disabled.has(parent)) || /^(false|0)$/i.test(element.getAttribute('enabled') ?? '')) {
      disabled.add(node)
      continue
    }
    const owner = node.interactive ? node : parent && owners.get(parent)
    if (!owner) continue
    owners.set(node, owner)
    if (/Button$/i.test(owner.role) || icon.test(role)) buttons.add(owner)
    if (element.getAttribute('text')?.trim() || fields.some(key => element.getAttribute(key)?.trim()))
      named.add(owner)
  }
  return { owners, buttons, named }
}

export function inspectAccessibility(
  doc: Document, image: { width: number; height: number }, platform: Platform, manual?: number,
): Measurement & { issue?: LayoutIssue; findings: AccessFinding[] } {
  const basis = measurement(doc, platform, manual)
  const { nodes, issue } = layoutNodes(doc, image)
  if (issue) return { ...basis, issue, findings: [] }
  const fields = nameFields[platform]
  const { owners, buttons, named } = targets(nodes, fields)
  const findings: AccessFinding[] = []
  for (const node of nodes) {
    if (owners.get(node) !== node) continue
    const { element, visible: box } = node
    // A partly visible box cannot establish the size of the whole target.
    // Tolerate only the rounding error from intersecting fractional points.
    const clipped = /^(true|1)$/i.test(element.getAttribute('clipped') ?? '') ||
      node.box.some((value, i) => Math.abs(value - box[i]) > 1e-6)
    const size: [number, number] | undefined = basis.scale && !clipped
      ? [node.box[2] / basis.scale, node.box[3] / basis.scale] : undefined
    const location = { element, box, ...(size && { size }) }
    if (!size) findings.push({ ...location, kind: 'unknownSize' })
    else if (size.some(value => value < basis.threshold)) findings.push({ ...location, kind: 'small' })
    if (buttons.has(node) && !named.has(node)) {
      const explicit = fields.some(key => element.hasAttribute(key))
      findings.push({ ...location, kind: explicit ? 'missingName' : 'unknownName' })
    }
    if (findings.length > 200) return { ...basis, issue: 'limit', findings: [] }
  }
  return { ...basis, findings }
}
