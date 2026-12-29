// SPDX-License-Identifier: MIT
import { DOMParser } from '@xmldom/xmldom'
import { createHash } from 'node:crypto'
import { AutomationFault, isRecord, MAX_REQUEST_BYTES } from '../common/automation/protocol'
import type { PhonePlatform } from '../common/automation/phone'
import type { ControlSelector } from '../common/automation/workflowProject'
import { compatibleFrame, frameBounds, projectedTap, type TapFrame } from './phoneHit'

export type Bounds = [number, number, number, number]
interface NodeInfo {
  recordingText?: boolean
  label: string
  role: string
  bounds?: Bounds
  key: string
  enabled: boolean
  availabilityUnknown?: boolean
  inResourceApp?: boolean
  actionable: boolean
  checked?: boolean
  focused?: boolean
  parent?: NodeInfo
  hidden?: boolean
  sensitive?: boolean
  synthetic?: boolean
  duplicate?: boolean
  duplicateLabel?: boolean
}
interface AndroidResource {
  target?: NodeInfo | 'ambiguous' | 'unavailable'
  unavailableReason?: 'hidden' | 'disabled' | 'unreachable'
}
// A comparison reads all selected IDs from the same hierarchy. Keep its
// results local to the caller, separate from a tap's single fingerprint.
export interface ComparisonLookup {
  appId: string
  resources: Map<string, AndroidResource>
  observe(role: string, label: string, sensitive: boolean): void
  structure?(node: Pick<NodeInfo, 'role' | 'hidden' | 'sensitive' | 'bounds'>, owner?: string, resource?: string): void
}
export interface PhoneLayout {
  // Only populated for opt-in desktop recording, never a raw hierarchy.
  recordingTitles?: string[]
  platform: PhonePlatform
  android?: AndroidResource & {
    fingerprint: string
    id: string
  }
  width: number
  height: number
  rotation?: number
  controls: NodeInfo[]
  // Every visible control can block a tap, including disabled controls and
  // those beyond the numbering limit. Absent if the geometry is unreliable.
  hitboxes?: Bounds[]
  // Used for synchronized taps and project mappings. Includes disabled and co-located targets.
  regions?: NodeInfo[]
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
export class IncompleteLayout extends AutomationFault {
  constructor() { super('UNAVAILABLE', 'UI hierarchy is incomplete') }
}
function clean(value: unknown, limit = 120) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, limit) : ''
}
function controlRole(name: string, strict?: boolean) {
  const role = clean(name, 121)
  if (strict && role.length > 120) unavailable()
  return role.slice(0, 120)
}
const actions =
  /(?:Button|Switch|CheckBox|Radio|TextInput|EditText|TextField|TextArea|SearchField|SearchBar|Link|Cell|MenuItem|PickerWheel|Segment|Tab|Toggle|Slider|ComboBox)$/i
// Explicit loading indicators may intercept a tap without exposing a click
// action. Treat their visible bounds as blockers, never as numbered targets.
const loadingRegion =
  /^(?:ProgressBar|ProgressIndicator|LoadingProgress|ActivityIndicator|LoadingIndicator|BusyIndicator|LoadingMask|LoadingOverlay|Mask|Overlay)$/i
const inputRole = /Input|EditText|TextField|TextArea|Search|Password|Secure|Keyboard|AutoComplete/i
// Match field names in both accessibility descriptions and resource IDs.
// Split acronyms before lowercasing (PINValue, apiKey, pin_value, api-key).
function sensitiveRecordingField(value: string) {
  const words = value.normalize('NFKC').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
    .replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/[^\p{L}]+/gu, ' ')
  return /\b(?:pin|otp|pwd|ssn|cvv|cvc)\b/.test(words) ||
    /password|passcode|secret|token|account|email|phone|credential|username|fullname|address|verification|apikey|accesskey|privatekey|验证码|密码|帐号|账号|密钥|姓名|手机|电话|地址|邮箱/.test(words.replaceAll(' ', ''))
}
// Do not copy arbitrary accessibility classes into a portable script.
const portableRole =
  /^(?:Button|ImageButton|ToggleButton|CheckBox|Switch|SwitchCompat|RadioButton|MenuItem|Tab|TabItem|Link|Cell|Segment|Toggle|Text|TextView|StaticText|LinearLayout|FrameLayout|RelativeLayout|ConstraintLayout|Row|Column|ListItem)$/
const xmlRect = /^\[\s*(-?\d+),\s*(-?\d+)\s*\]\[\s*(-?\d+),\s*(-?\d+)\s*\]$/

interface WaitLookup {
  gone?: ControlSelector | string
  present: boolean
  hasContent: boolean
  hasAppContent?: boolean
}

// Absence must include static indicators, disabled controls and secondary
// accessibility labels. The numbered observation omits some of these.
function inspectVisible(wait: WaitLookup, node: NodeInfo, labels: unknown[], resourceId?: string) {
  const target = wait.gone
  if (!target || node.hidden) return
  if (typeof target !== 'string' && 'resourceId' in target) {
    if (target.resourceId === resourceId) wait.present = true
    return
  }
  const texts = labels.map(value => clean(value, 121)).filter(Boolean)
  if (texts.some(text => text.length > 120)) unavailable()
  if (typeof target === 'string') {
    if (texts.some(text => text.toLowerCase().includes(target))) wait.present = true
    return
  }
  if (target.label !== undefined && !texts.includes(target.label)) return
  if (!target.role || node.role === target.role) wait.present = true
  // A wrapper (including a non-interactive mask) can carry its label on
  // a child. Keep waiting while the selected role encloses that label.
  if (target.label && target.role) {
    for (let parent = node.parent; parent && !wait.present; parent = parent.parent)
      if (parent.role === target.role) wait.present = true
  }
}

interface Lookup {
  recording?: boolean
  resourceId?: string
  controlTap?: boolean
  comparison?: ComparisonLookup
  wait?: WaitLookup
}

function xmlLayout(
  source: string,
  artifact: Record<string, unknown>,
  platform: PhonePlatform,
  { resourceId, controlTap, comparison, wait, recording }: Lookup,
) {
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) unavailable()
  const doc = new DOMParser({ onError: () => unavailable() }).parseFromString(source, 'application/xml')
  const root = doc.documentElement
  if (!root) unavailable()
  const strict = comparison || wait || recording
  if (strict && (!Number.isInteger(artifact.width) || !Number.isInteger(artifact.height))) unavailable()
  let width = Number(artifact.width),
    height = Number(artifact.height)
  let rotation: number | undefined
  if (platform === 'android') {
    if (strict && root.tagName !== 'hierarchy') unavailable()
    const value = root.getAttribute('rotation')
    if (value !== null && !/^[0-3]$/.test(value)) unavailable()
    if (value !== null) {
      rotation = Number(value)
      if (rotation % 2) [width, height] = [height, width]
    }
  }
  const elements = Array.from(doc.getElementsByTagName('*'))
  if (elements.length > 20000) throw new IncompleteLayout()
  const nodes: NodeInfo[] = []
  const parents = new Map<object, NodeInfo>()
  let reliable = true
  const resourceApp = wait?.gone && resourceId?.split(':')[0]
  const android: PhoneLayout['android'] =
    resourceId && platform === 'android' && root.tagName === 'hierarchy' && root.hasAttribute('rotation')
      ? { fingerprint: createHash('sha256').update(source).digest('hex'), id: resourceId }
      : undefined
  for (const el of elements) {
    const get = (key: string) => el.getAttribute(key) ?? ''
    if (strict && ['truncated', 'incomplete'].some(key => el.hasAttribute(key) && !/^(?:false|0)$/i.test(get(key))))
      throw new IncompleteLayout()
    if (recording && ['sensitive', 'isSensitive', 'secure', 'isSecure', 'isPasswordField'].some(
      key => el.hasAttribute(key) && !/^(?:false|0)$/i.test(get(key)),
    )) unavailable()
    if ((comparison || wait?.gone || recording) && ['password', 'isPassword', 'editable', 'isEditable'].some(
      key => el.hasAttribute(key) && !/^(?:true|false|0|1)$/i.test(get(key)),
    )) unavailable()
    if (
      ['visible', 'visible-to-user', 'enabled', 'clickable'].some(
        (name) => el.hasAttribute(name) && !/^(true|false)$/.test(get(name)),
      )
    ) {
      if (android || controlTap) unavailable()
      reliable = false
    }
    const parent = (el.parentNode && parents.get(el.parentNode)) || undefined
    const hidden = parent?.hidden || get('visible') === 'false' || get('visible-to-user') === 'false'
    // Never compare a suffix extracted from a truncated qualified class name.
    const name = get('class') || el.tagName
    const role = controlRole(name.slice(name.lastIndexOf('.') + 1), controlTap) || 'View'
    const type = get('resource-id') || get('id') || get('key')
    const coords = xmlRect.exec(get('bounds'))
    if (wait?.gone && el.hasAttribute('bounds') && !coords) unavailable()
    const clickable = get('clickable')
    const password = [get('password'), get('isPassword')].some(v => /^(true|1)$/i.test(v))
    const editable = [get('editable'), get('isEditable')].some(v => /^(true|1)$/i.test(v))
    const owner = get('package') || get('bundleName')
    const otherApp = comparison && owner && owner !== comparison.appId
    const rawLabel = password && !comparison
      ? ''
      : get('text') || get('description') || get('content-desc') || get('accessibilityText')
    const privateField = recording && ['resource-id', 'id', 'key', 'description', 'content-desc', 'accessibilityText', 'text']
      .some(key => el.hasAttribute(key) && sensitiveRecordingField(get(key)))
    const node: NodeInfo = {
      ...(recording && { recordingText: !!get('text') && !/[\p{C}]/u.test(get('text')) }),
      parent,
      hidden,
      role,
      sensitive: parent?.sensitive || inputRole.test(role) || password || editable || !!otherApp || !!privateField,
      key: owner + '/' + type,
      label: password ? '' : clean(rawLabel, 121),
      bounds: coords ? (coords.slice(1).map(Number) as Bounds) : undefined,
      enabled: parent?.enabled !== false && get('enabled') !== 'false',
      availabilityUnknown: wait && !get('enabled'),
      inResourceApp: resourceApp ? get('package') === resourceApp : undefined,
      actionable:
        clickable === 'true' || get('editable') === 'true' || (clickable !== 'false' && actions.test(role)),
      checked: get('checkable') === 'true' ? get('checked') === 'true' : undefined,
      focused: get('focused') === 'true' || undefined,
    }
    comparison?.observe(role, node.sensitive ? rawLabel : node.label, !!node.sensitive)
    comparison?.structure?.(node, owner, get('resource-id'))
    parents.set(el, node)
    // Count even hidden, disabled and co-located duplicates before building
    // the numbered list. A resource ID must belong to the foreground package.
    const id = get('resource-id')
    if (wait?.gone) inspectVisible(wait, node, password ? [] :
      [get('text'), get('description'), get('content-desc'), get('accessibilityText')], id)
    const resource = android && id === android.id ? android : comparison?.resources.get(id)
    if (resource) {
      if (resource.target) resource.target = 'ambiguous'
      else if (
        el.tagName === 'node' &&
        get('package') === id.split(':')[0] &&
        get('enabled') === 'true' &&
        clickable === 'true' &&
        node.enabled &&
        !hidden
      ) {
        resource.target = node
      } else {
        resource.target = 'unavailable'
        if (wait) resource.unavailableReason = hidden ? 'hidden' : !node.enabled ? 'disabled' : 'unreachable'
      }
    }
    nodes.push(node)
  }
  return { width, height, rotation, nodes, android, reliable }
}

function iosLayout(source: string, { controlTap, comparison, wait }: Lookup) {
  const data = JSON.parse(source)
  if (!isRecord(data) || !Array.isArray(data.elements)) unavailable()
  if (data.elements.length > 10000 || ((comparison || wait) && (data.truncated || data.incomplete)))
    throw new IncompleteLayout()
  if ((comparison || wait) && (!Number.isInteger(data.screenWidth) || !Number.isInteger(data.screenHeight)))
    unavailable()
  const nodes: NodeInfo[] = []
  const ancestors: NodeInfo[] = []
  let reliable = true
  for (const item of data.elements) {
    if (!isRecord(item) || typeof item.type !== 'string') unavailable()
    if (item.availabilityUnknown || ['visible', 'enabled'].some(key => key in item && typeof item[key] !== 'boolean')) {
      if (controlTap) unavailable()
      reliable = false
    }
    const depth = Number(item.depth ?? 0)
    if (!Number.isInteger(depth) || depth < 0 || depth > 128) unavailable()
    if (wait?.gone && 'depth' in item && !Number.isInteger(item.depth)) unavailable()
    if ((comparison || wait) && (item.truncated || item.incomplete)) throw new IncompleteLayout()
    if ((comparison || wait) && (depth > ancestors.length || !item.type.trim() ||
        ['label', 'name'].some(key => key in item && typeof item[key] !== 'string'))) unavailable()
    ancestors.length = depth
    const parent = ancestors[depth - 1]
    const role = controlRole(item.type.trim().replace(/^XCUIElementType/, ''), controlTap)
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
    const label = role === 'SecureTextField' && !comparison ? '' : clean(item.label, 121) || clean(item.name, 121)
    const node: NodeInfo = {
      parent,
      role,
      bounds,
      key: clean(item.name),
      label: role === 'SecureTextField' ? role : label,
      sensitive: parent?.sensitive || inputRole.test(role) || role === 'TextView',
      synthetic: role === 'SecureTextField' || !clean(item.label),
      hidden: parent?.hidden || item.visible === false,
      enabled: parent?.enabled !== false && item.enabled !== false,
      availabilityUnknown: wait && (item.visible === undefined || item.enabled === undefined),
      actionable: actions.test(role) || role === 'TextView',
      focused: item.focused === true || undefined,
    }
    if (wait?.gone) inspectVisible(wait, node, role === 'SecureTextField' ? [] : [item.label, item.name])
    if (comparison) {
      const rawLabel = typeof item.label === 'string' && item.label.trim() ? item.label : item.name
      comparison.observe(role, node.sensitive && typeof rawLabel === 'string' ? rawLabel : label, !!node.sensitive)
      comparison.structure?.(node)
    }
    nodes.push(node)
    ancestors.push(node)
  }
  return {
    width: Number(data.screenWidth),
    height: Number(data.screenHeight),
    rotation: typeof data.rotation === 'number' && [0, 90, 180, 270].includes(data.rotation)
      ? data.rotation / 90 : undefined,
    nodes,
    android: undefined,
    reliable,
  }
}

export function phoneLayout(platform: PhonePlatform, result: unknown, resourceId?: string, recording = false): PhoneLayout {
  return parseLayout(platform, result, { resourceId, recording })
}

export function phoneControlLayout(platform: PhonePlatform, result: unknown, lookup?: string | ComparisonLookup): PhoneLayout {
  return parseLayout(platform, result, typeof lookup === 'string'
    ? { controlTap: true, resourceId: lookup }
    : { controlTap: true, comparison: lookup })
}

// A polling sample cannot use the best-effort, shortened observation list
// to establish uniqueness or absence. Reject partial trees as a whole.
export function phoneWaitLayout(
  platform: PhonePlatform, result: unknown, resourceId?: string, gone?: ControlSelector | string,
): PhoneLayout | 'empty' | 'incomplete' | 'present' | 'wrong-app' {
  try {
    const wait: WaitLookup = { gone, present: false, hasContent: false }
    const layout = parseLayout(platform, result, { controlTap: true, wait, resourceId })
    if (layout.truncated || !layout.hitboxes || (resourceId && !layout.android)) return 'incomplete'
    if (wait.present) return 'present'
    if (gone ? !wait.hasContent : !layout.text.length && !layout.regions?.length) return 'empty'
    // A resumed activity can be behind a system dialog. Its package must
    // also own visible page content in the sampled hierarchy.
    if (gone && resourceId && !wait.hasAppContent) return 'wrong-app'
    return layout
  } catch {
    return 'incomplete'
  }
}

function parseLayout(platform: PhonePlatform, result: unknown, lookup: Lookup): PhoneLayout {
  if (
    !isRecord(result) ||
    !isRecord(result.artifact) ||
    !(result.bytes instanceof Uint8Array) ||
    result.artifact.mimeType !== (platform === 'ios' ? 'application/json' : 'application/xml')
  )
    unavailable()
  const strict = lookup.comparison || lookup.wait || lookup.recording
  if (result.artifact.truncated || result.bytes.byteLength > MAX_REQUEST_BYTES ||
      (strict && (result.artifact.incomplete || result.truncated || result.incomplete))) throw new IncompleteLayout()
  if (strict && result.artifact.byteLength !== undefined &&
      result.artifact.byteLength !== result.bytes.byteLength) throw new IncompleteLayout()
  const source = strict
    ? new TextDecoder('utf-8', { fatal: true }).decode(result.bytes)
    : Buffer.from(result.bytes).toString('utf8')
  const { width, height, rotation, nodes, android, reliable } =
    platform === 'ios' ? iosLayout(source, lookup) : xmlLayout(source, result.artifact, platform, lookup)
  if (![width, height].every((v) => Number.isFinite(v) && v > 0 && v <= 16384)) unavailable()

  const controls: NodeInfo[] = []
  let hitboxes: Bounds[] | undefined = reliable ? [] : undefined
  let shortened = false
  const labels = new Set<string>()
  const unique = new Map<string, NodeInfo>()
  const merged: NodeInfo[] = []
  const titles: string[] = []
  // Input can also appear on a clickable wrapper or one of its children.
  // Mark the path back up the tree without marking unrelated siblings.
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i]
    if (node.sensitive && node.parent) node.parent.sensitive = true
  }
  for (const node of nodes) {
    if (node.hidden) {
      // Include labels of hidden wrappers in the ambiguity check, never in
      // the visible list or on a visible ancestor.
      if (lookup.controlTap && node.label && !node.synthetic) {
        for (let parent = node.parent, depth = 0; parent?.hidden && depth < 12; parent = parent.parent, depth++) {
          if (!parent.actionable) continue
          if (!parent.label) {
            parent.label = node.label
            parent.synthetic = false
          }
          break
        }
      }
      continue
    }
    const region = node.actionable || actions.test(node.role) ||
      ((lookup.controlTap || android) && loadingRegion.test(node.role))
    // A visible control with missing or clipped bounds might cover the
    // proposed center even if excluded from the numbered list.
    if (!node.bounds) {
      if (lookup.wait?.gone && node.label) unavailable()
      if ((android || lookup.controlTap) && node.actionable) unavailable()
      if (region) hitboxes = undefined
      continue
    }
    const [x, y, right, bottom] = node.bounds
    if (
      ![x, y, right, bottom].every(Number.isFinite) ||
      x < 0 ||
      y < 0 ||
      right <= x ||
      bottom <= y ||
      right > width ||
      bottom > height
    ) {
      if (lookup.wait?.gone) unavailable()
      if ((android || lookup.controlTap) && node.actionable) unavailable()
      if (region) hitboxes = undefined
      continue
    }
    const wait = lookup.wait
    if (wait?.gone && !/^(?:hierarchy|Root|Application|Window)$/i.test(node.role) &&
        ((node.label && node.role !== 'SecureTextField') || (typeof wait.gone !== 'string' && node.actionable))) {
      wait.hasContent = true
      if (node.inResourceApp) wait.hasAppContent = true
    }
    if (node.label) {
      if (node.label.length > 120) {
        shortened = true
        node.label = node.label.slice(0, 120)
      }
      labels.add(node.label)
      if (node.recordingText && !node.actionable && node.enabled && !node.focused &&
          /^(?:TextView|StaticText|Text|Heading)$/.test(node.role)) titles.push(node.label)
      // Many list rows are clickable containers with the text on a child.
      for (
        let ancestor = node.parent, depth = 0;
        ancestor && depth < 12;
        ancestor = ancestor.parent, depth++
      ) {
        if (!ancestor.actionable) continue
        if (!ancestor.label) {
          ancestor.label = node.label
          ancestor.synthetic = node.synthetic
          if (!portableRole.test(node.role)) ancestor.sensitive = true
        }
        break
      }
    }
    if (!node.enabled || !node.actionable) {
      if (region) hitboxes?.push(node.bounds)
      continue
    }
    const key = node.bounds.join(',')
    const duplicate = unique.get(key)
    if (duplicate) {
      if (android && (android.target === node || android.target === duplicate)) android.target = 'ambiguous'
      duplicate.duplicate = true
      merged.push(node)
      if (!duplicate.label) {
        duplicate.label = node.label
        duplicate.synthetic = node.synthetic
      }
      continue
    }
    unique.set(key, node)
    controls.push(node)
    hitboxes?.push(node.bounds)
  }
  // A control hidden by bounds de-duplication can still make a label at a
  // different position ambiguous. Check after child text has been promoted.
  const mergedLabels = new Map<string, Set<string>>()
  for (const { label, role } of merged) {
    if (!label) continue
    const roles = mergedLabels.get(label) ?? new Set<string>()
    roles.add(role)
    mergedLabels.set(label, roles)
  }
  for (const node of controls) {
    const roles = mergedLabels.get(node.label)
    if (roles) node.duplicateLabel = true
    if (roles?.has(node.role)) node.duplicate = true
    if (!node.label) {
      node.synthetic = true
      node.label = clean(node.key.split('/').pop()) || node.role
    }
  }
  const layout: PhoneLayout = {
    platform,
    width,
    height,
    rotation,
    controls: controls.slice(0, 80),
    hitboxes,
    android,
    text: [...labels].slice(0, 150),
    truncated: shortened || controls.length > 80 || labels.size > 150,
  }
  if (lookup.controlTap) layout.regions = nodes.filter(node => node.actionable || actions.test(node.role))
  // A field's value can be echoed on an unrelated sibling. Avoid deriving
  // assertions from the whole sample, including ancestors and hidden fields.
  if (lookup.recording && labels.size && !layout.truncated && hitboxes && !nodes.some(node => node.sensitive))
    layout.recordingTitles = titles
  return layout
}

// The index is local to this layout, in the same order as elementsFor().
// Copy only the two workflow fields. Never retain a node, its key or parents.
export function portableTarget(layout: PhoneLayout, index: number, device?: string) {
  const node = layout.controls[index]
  if (!node || layout.truncated || node.sensitive || node.synthetic || node.duplicate) return
  const { label, role } = node
  if (!label || /\p{C}/u.test(label) || !portableRole.test(role)) return
  if (device && (label === device || (device.length >= 4 && label.includes(device)))) return
  if (layout.controls.some((other) => other !== node && other.label === label && other.role === role))
    return
  return { label, role }
}

export function recordableTarget(layout: PhoneLayout, frame: TapFrame, index: number, device?: string) {
  const target = portableTarget(layout, index, device)
  if (target && typeof projectedTap(layout, frame, index) !== 'string') return target
}

export function layoutMatches(previous: PhoneLayout, current: PhoneLayout) {
  // Element numbers are local to one observation. Recheck the control set, including
  // identifiers that can distinguish two visually identical screens.
  const signature = (l: PhoneLayout) =>
    JSON.stringify([
      l.width,
      l.height,
      l.rotation,
      l.truncated,
      l.hitboxes,
      l.controls.map((n) => [
        n.key,
        n.role,
        n.label,
        n.bounds,
        n.checked,
        n.focused,
        n.sensitive,
        n.synthetic,
        n.duplicate,
        n.duplicateLabel,
      ]),
    ])
  return signature(previous) === signature(current)
}

export function elementsFor(
  layout: PhoneLayout,
  frame: { width: number; height: number },
  first: number,
): PhoneElement[] {
  if (!compatibleFrame(layout, frame)) unavailable()
  return layout.controls.map(({ role, label, bounds, checked, focused }, i) => {
    return {
      id: first + i,
      role,
      label,
      checked,
      focused,
      bounds: frameBounds(bounds!, layout, frame),
    }
  })
}
