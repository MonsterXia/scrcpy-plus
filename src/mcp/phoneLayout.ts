// SPDX-License-Identifier: MIT
import { DOMParser } from '@xmldom/xmldom'
import { AutomationFault, isRecord, MAX_REQUEST_BYTES } from '../common/automation/protocol'
import type { PhonePlatform } from '../common/automation/mcp'

export type Bounds = [number, number, number, number]
interface NodeInfo {
  label: string
  role: string
  bounds?: Bounds
  key: string
  enabled: boolean
  actionable: boolean
  checked?: boolean
  focused?: boolean
  parent?: NodeInfo
  hidden?: boolean
}
export interface PhoneLayout {
  width: number
  height: number
  rotation?: number
  controls: NodeInfo[]
  text: string[]
  truncated: boolean
}
export interface PhoneElement {
  id: number
  role: string
  label: string
  bounds: Bounds
  checked?: boolean
  focused?: boolean
}
function unavailable(): never {
  throw new AutomationFault('UNAVAILABLE', 'UI hierarchy or display size is invalid')
}
function clean(value: unknown, limit = 120) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, limit) : ''
}
const actions =
  /(?:Button|Switch|CheckBox|Radio|TextInput|EditText|TextField|TextArea|SearchField|SearchBar|Link|Cell|MenuItem|PickerWheel|Segment|Tab|Toggle|Slider|ComboBox)$/i
const xmlRect = /^\[\s*(-?\d+),\s*(-?\d+)\s*\]\[\s*(-?\d+),\s*(-?\d+)\s*\]$/

function xmlLayout(source: string, artifact: Record<string, unknown>, platform: PhonePlatform) {
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) unavailable()
  const doc = new DOMParser({ onError: () => unavailable() }).parseFromString(source, 'application/xml')
  const root = doc.documentElement
  if (!root) unavailable()
  let width = Number(artifact.width),
    height = Number(artifact.height)
  let rotation: number | undefined
  if (platform === 'android') {
    const value = root.getAttribute('rotation')
    if (value !== null && !/^[0-3]$/.test(value)) unavailable()
    rotation = Number(value ?? 0)
    if (rotation % 2) [width, height] = [height, width]
  }
  const elements = Array.from(doc.getElementsByTagName('*'))
  if (elements.length > 20000) unavailable()
  const nodes: NodeInfo[] = []
  const parents = new Map<object, NodeInfo>()
  for (const el of elements) {
    const get = (key: string) => el.getAttribute(key) ?? ''
    const parent = (el.parentNode && parents.get(el.parentNode)) || undefined
    const hidden = parent?.hidden || get('visible') === 'false' || get('visible-to-user') === 'false'
    const role =
      clean(get('class') || el.tagName)
        .split('.')
        .at(-1) || 'View'
    const type = get('resource-id') || get('id') || get('key')
    const coords = xmlRect.exec(get('bounds'))
    const clickable = get('clickable')
    const node: NodeInfo = {
      parent,
      hidden,
      role,
      key: (get('package') || get('bundleName')) + '/' + type,
      label:
        get('password') === 'true'
          ? ''
          : clean(get('text') || get('description') || get('content-desc') || get('accessibilityText'), 121),
      bounds: coords ? (coords.slice(1).map(Number) as Bounds) : undefined,
      enabled: parent?.enabled !== false && get('enabled') !== 'false',
      actionable:
        clickable === 'true' || get('editable') === 'true' || (clickable !== 'false' && actions.test(role)),
      checked: get('checkable') === 'true' ? get('checked') === 'true' : undefined,
      focused: get('focused') === 'true' || undefined,
    }
    parents.set(el, node)
    nodes.push(node)
  }
  return { width, height, rotation, nodes }
}

function iosLayout(source: string) {
  const data = JSON.parse(source)
  if (!isRecord(data) || !Array.isArray(data.elements) || data.elements.length > 10000) unavailable()
  const nodes: NodeInfo[] = []
  const ancestors: NodeInfo[] = []
  for (const item of data.elements) {
    if (!isRecord(item) || typeof item.type !== 'string') unavailable()
    const depth = Number(item.depth ?? 0)
    if (!Number.isInteger(depth) || depth < 0 || depth > 128) unavailable()
    ancestors.length = depth
    const parent = ancestors[depth - 1]
    const role = clean(item.type).replace(/^XCUIElementType/, '')
    const r = item.rect
    let bounds: Bounds | undefined
    if (isRecord(r)) {
      const { x, y, width, height } = r
      if (
        typeof x === 'number' &&
        typeof y === 'number' &&
        typeof width === 'number' &&
        typeof height === 'number'
      )
        bounds = [x, y, x + width, y + height]
    }
    const node: NodeInfo = {
      parent,
      role,
      bounds,
      key: clean(item.name),
      label: role === 'SecureTextField' ? role : clean(item.label, 121) || clean(item.name, 121),
      hidden: parent?.hidden || item.visible === false,
      enabled: parent?.enabled !== false && item.enabled !== false,
      actionable: actions.test(role) || role === 'TextView',
      focused: item.focused === true || undefined,
    }
    nodes.push(node)
    ancestors.push(node)
  }
  return { width: Number(data.screenWidth), height: Number(data.screenHeight), rotation: undefined, nodes }
}

export function phoneLayout(platform: PhonePlatform, result: unknown): PhoneLayout {
  if (
    !isRecord(result) ||
    !isRecord(result.artifact) ||
    result.artifact.truncated ||
    !(result.bytes instanceof Uint8Array) ||
    result.bytes.byteLength > MAX_REQUEST_BYTES ||
    result.artifact.mimeType !== (platform === 'ios' ? 'application/json' : 'application/xml')
  )
    unavailable()
  const source = Buffer.from(result.bytes).toString('utf8')
  const { width, height, rotation, nodes } =
    platform === 'ios' ? iosLayout(source) : xmlLayout(source, result.artifact, platform)
  if (![width, height].every((v) => Number.isFinite(v) && v > 0 && v <= 16384)) unavailable()

  const controls: NodeInfo[] = []
  let shortened = false
  const labels = new Set<string>()
  const unique = new Map<string, NodeInfo>()
  for (const node of nodes) {
    if (node.hidden || !node.bounds) continue
    const [x, y, right, bottom] = node.bounds
    if (
      ![x, y, right, bottom].every(Number.isFinite) ||
      x < 0 ||
      y < 0 ||
      right <= x ||
      bottom <= y ||
      right > width ||
      bottom > height
    )
      continue
    if (node.label) {
      if (node.label.length > 120) {
        shortened = true
        node.label = node.label.slice(0, 120)
      }
      labels.add(node.label)
      // Many list rows are clickable containers with the text on a child.
      for (
        let ancestor = node.parent, depth = 0;
        ancestor && depth < 12;
        ancestor = ancestor.parent, depth++
      ) {
        if (!ancestor.actionable) continue
        if (!ancestor.label) ancestor.label = node.label
        break
      }
    }
    if (!node.enabled || !node.actionable) continue
    const key = node.bounds.join(',')
    const duplicate = unique.get(key)
    if (duplicate) {
      if (!duplicate.label) duplicate.label = node.label
      continue
    }
    unique.set(key, node)
    controls.push(node)
  }
  for (const node of controls) {
    if (!node.label) node.label = clean(node.key.split('/').pop()) || node.role
  }
  return {
    width,
    height,
    rotation,
    controls: controls.slice(0, 80),
    text: [...labels].slice(0, 150),
    truncated: shortened || controls.length > 80 || labels.size > 150,
  }
}

export function layoutMatches(previous: PhoneLayout, current: PhoneLayout) {
  // Element numbers are local to one observation. Recheck the control set, including
  // identifiers that can distinguish two visually identical screens.
  const signature = (l: PhoneLayout) =>
    JSON.stringify([
      l.width,
      l.height,
      l.rotation,
      l.controls.map((n) => [n.key, n.role, n.label, n.bounds, n.checked, n.focused]),
    ])
  return signature(previous) === signature(current)
}

export function elementsFor(
  layout: PhoneLayout,
  frame: { width: number; height: number },
  first: number,
): PhoneElement[] {
  const sx = frame.width / layout.width,
    sy = frame.height / layout.height
  if (Math.abs(sx / sy - 1) > 0.025) unavailable()
  return layout.controls.map(({ role, label, bounds, checked, focused }, i) => {
    const [x, y, right, bottom] = bounds!
    return {
      id: first + i,
      role,
      label,
      checked,
      focused,
      bounds: [
        Math.floor(x * sx),
        Math.floor(y * sy),
        Math.min(frame.width, Math.ceil(right * sx)),
        Math.min(frame.height, Math.ceil(bottom * sy)),
      ],
    }
  })
}
