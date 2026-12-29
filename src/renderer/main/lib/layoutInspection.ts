// SPDX-License-Identifier: MIT
import type { Document, Element } from '@xmldom/xmldom'

export type Box = [x: number, y: number, width: number, height: number]
export type LayoutIssue = 'mismatch' | 'incomplete' | 'limit'
type Size = { width: number; height: number }

export interface LayoutNode {
  element: Element
  role: string
  box: Box
  visible: Box
  parent?: LayoutNode
  scrollable: boolean
  interactive: boolean
  sensitive: boolean
}

export interface Finding {
  kind: 'overflow' | 'truncated' | 'overlap' | 'ellipsis' | 'scroll' | 'layer'
  element: Element
  other?: Element
  box: Box
}

const yes = (value: string | null) => /^(true|1)$/i.test(value ?? '')
const no = (value: string | null) => /^(false|0)$/i.test(value ?? '')
const buttons = /(?:Button|CheckBox|Radio|Switch|Toggle|Link|MenuItem|Slider|Tab|Segment|PickerWheel)$/i
const scrolling = /(?:ScrollView|RecyclerView|ListView|CollectionView|Scroll|List|Table)$/i
const decoration = /^(?:ImageView|Image|Icon|Badge|Overlay|Mask|ProgressBar|LoadingProgress|ActivityIndicator)$/i

function intersect([x, y, w, h]: Box, [a, b, c, d]: Box): Box | undefined {
  const left = Math.max(x, a), top = Math.max(y, b)
  const width = Math.min(x + w, a + c) - left, height = Math.min(y + h, b + d) - top
  if (width > 0 && height > 0) return [left, top, width, height]
}

function contains([x, y, w, h]: Box, [a, b, c, d]: Box) {
  return a >= x && b >= y && a + c <= x + w && b + d <= y + h
}

// prepareLayoutElements converts Android and HarmonyOS corner pairs. iOS
// elements may already have fractional coordinates in the screenshot space.
function geometry(element: Element): Box | null | undefined {
  const values = ['x', 'y', 'width', 'height'].map(key => element.getAttribute(key))
  const bounds = element.getAttribute('bounds')
  if (bounds === null && values.every(v => v === null)) return undefined
  if (values.some(v => !/^-?\d+(?:\.\d+)?$/.test(v ?? '') || Math.abs(Number(v)) > 1e6)) return null
  const [x, y, w, h] = values.map(Number)
  if (w < 0 || h < 0) return null
  if (bounds !== null) {
    const corners = /^\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$/.exec(bounds)
    if (!corners || [x, y, x + w, y + h].some((n, i) => n !== Number(corners[i + 1]))) return null
  }
  return [x, y, w, h]
}

// Enumerate in document order. A screen size must be established independently
// of content extents: neither a cropped subtree nor a long line proves scale.
export function layoutNodes(doc: Document, image: Size): { issue?: LayoutIssue; nodes: LayoutNode[] } {
  const root = doc.documentElement
  if (!root || doc.doctype) return { issue: 'incomplete', nodes: [] }
  const { width, height } = image
  const screen: Box = [0, 0, width, height]
  if (![width, height].every(n => Number.isFinite(n) && n > 0 && n <= 16384))
    return { issue: 'mismatch', nodes: [] }
  let anchored = root.hasAttribute('screenWidth') || root.hasAttribute('screenHeight')
  if (anchored && (Number(root.getAttribute('screenWidth')) !== width || Number(root.getAttribute('screenHeight')) !== height))
    return { issue: 'mismatch', nodes: [] }
  const nodes: LayoutNode[] = []
  let count = 0
  function visit(
    element: Element, depth: number, viewport?: Box, parent?: LayoutNode, sensitive = false,
  ): LayoutIssue | undefined {
    if (++count > 20000 || depth > 128) return 'limit'
    const get = (name: string) => element.getAttribute(name)
    if (element.tagName === 'parsererror' ||
        ['truncated', 'incomplete'].some(k => element.hasAttribute(k) && !no(get(k)))) return 'incomplete'
    const visibility = [get('visible'), get('visible-to-user')]
    if (visibility.some(v => v !== null && !yes(v) && !no(v))) return 'incomplete'
    if (visibility.some(no) || yes(get('hidden'))) viewport = undefined
    const role = (get('class') || element.tagName).split('.').at(-1)!
    const scrollable = yes(get('scrollable')) || scrolling.test(role)
    const interactive = yes(get('clickable')) || (!no(get('clickable')) && buttons.test(role))
    sensitive ||= /EditText|TextInput|TextField|Password|Secure/i.test(role) ||
      ['password', 'isPassword', 'editable', 'isEditable'].some(key => yes(get(key)))
    const box = viewport && geometry(element)
    if (box === null || (viewport && !box && (interactive || scrollable || get('text')))) return 'incomplete'
    if (viewport && box) {
      const visible = intersect(box, viewport)
      if (visible) {
        if (!parent && box[0] === 0 && box[1] === 0 && box[2] === width && box[3] === height) anchored = true
        parent = { element, role, box, visible, parent, scrollable, interactive, sensitive }
        nodes.push(parent)
      }
      // Even offscreen subtrees may carry a warning that the dump is partial.
      if (!visible || scrollable) viewport = visible
    }
    for (let child = element.firstChild; child; child = child.nextSibling) {
      if (child.nodeType !== 1) continue
      const issue = visit(child as Element, depth + 1, viewport, parent, sensitive)
      if (issue) return issue
    }
  }
  const issue = visit(root, 0, screen)
  if (issue || !nodes.length) return { issue: issue ?? 'incomplete', nodes: [] }
  return anchored ? { nodes } : { issue: 'mismatch', nodes: [] }
}

function textFinding(node: LayoutNode, text: string, screen: Box): Finding | undefined {
  const { element, visible: box } = node
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (!contains(parent.box, node.box))
      return { kind: parent.scrollable ? 'scroll' : 'overflow', element, other: parent.element, box }
  }
  if (!contains(screen, node.box)) return { kind: 'overflow', element, box }
  const [kind] = textIndicators(node, text)
  if (kind) return { kind, element, box }
}

// A single-page check shows the leading hint. Comparisons also need the
// independent clipping signal when both pages already show an ellipsis.
export function textIndicators(node: LayoutNode, text: string) {
  const { element } = node
  const indicators: Finding['kind'][] = []
  const get = (name: string) => element.getAttribute(name)
  if (/(?:…|\.{3})$/.test(text) || /^(?:start|middle|end|ellipsis)$/i.test(get('ellipsize') || get('textOverflow') || ''))
    indicators.push('ellipsis')
  // Do not guess glyph widths from the language or from character counts.
  const max = yes(get('singleLine')) ? 1 : Number(get('maxLines'))
  const lines = Math.max(Number(get('lineCount')), text.split('\n').length)
  if (['clipped', 'textClipped', 'textTruncated'].some(key => yes(get(key))) ||
      (max > 0 && lines > max) || (max === 1 && Number(get('textWidthPx')) > node.box[2]))
    indicators.push('truncated')
  return indicators
}

function ancestor(a: LayoutNode, b: LayoutNode) {
  for (let parent = b.parent; parent; parent = parent.parent)
    if (parent === a) return true
  return false
}

export function inspectLayout(doc: Document, image: Size): { issue?: LayoutIssue; findings: Finding[] } {
  const { nodes, issue } = layoutNodes(doc, image)
  if (issue) return { issue, findings: [] }
  const screen: Box = [0, 0, image.width, image.height]
  const findings: Finding[] = []
  const candidates: { node: LayoutNode; layer: boolean; decorative: boolean }[] = []
  const limit = { issue: 'limit' as const, findings: [] }
  for (const node of nodes) {
    if (node.sensitive) continue
    const { element, interactive, role } = node
    const text = element.getAttribute('text')?.trim()
    if (text) {
      const finding = textFinding(node, text, screen)
      if (finding) findings.push(finding)
      if (findings.length > 200) return limit
    }
    const decorative = !interactive && decoration.test(role)
    const layer = decorative || yes(element.getAttribute('overlay')) || Number(element.getAttribute('zIndex')) > 0
    if (interactive || text || layer) candidates.push({ node, layer, decorative })
  }

  // Sweep the longer axis. Bound the dense case too; never return a partial
  // list that could be mistaken for the results of a complete inspection.
  const axis = image.height >= image.width ? 1 : 0
  candidates.sort((a, b) => a.node.visible[axis] - b.node.visible[axis])
  let checks = 0
  for (const [i, a] of candidates.entries()) {
    const rect = a.node.visible
    for (let j = i + 1; j < candidates.length; j++) {
      const b = candidates[j]
      if (b.node.visible[axis] >= rect[axis] + rect[axis + 2]) break
      if (++checks > 50000) return limit
      if (a.decorative && b.decorative) continue
      const box = intersect(rect, b.node.visible)
      if (!box || ancestor(a.node, b.node) || ancestor(b.node, a.node)) continue
      const stack = a.node.parent?.role === 'Stack' && a.node.parent === b.node.parent
      const kind = a.layer || b.layer || stack ? 'layer' : 'overlap'
      findings.push({ kind, element: a.node.element, other: b.node.element, box })
      if (findings.length > 200) return limit
    }
  }
  return { findings }
}
