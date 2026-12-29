// SPDX-License-Identifier: MIT
import type { Document, Element } from '@xmldom/xmldom'
import { androidId } from 'common/automation/workflowProject'
import { inspectLayout, layoutNodes, textIndicators, type Box, type Finding, type LayoutIssue } from './layoutInspection'

type Size = { width: number; height: number }
type Page = { doc: Document; image: Size; platform: 'android' | 'harmony' | 'ios' }
type Kind = Finding['kind']

export interface Item {
  element: Element
  box: Box
  text: string
  id?: string
  lines?: number
  kinds: Kind[]
  overlaps?: Box[]
}

interface Pair {
  issue?: LayoutIssue | 'orientation' | 'app' | 'empty'
  pageConflict: boolean
  first: Item[]
  second: Item[]
  matches: Map<number, number>
}

// Never match WDA name (which may be a translated label), accessibility
// node numbers, row indices, or text. Keep IDs from different fields distinct.
const idFields = {
  android: ['resource-id'],
  harmony: ['inspectorKey', 'inspectorId', 'key', 'id'],
  ios: ['accessibilityIdentifier'],
}

function identifiers(page: Page) {
  const unique = new Map<string, Element | null>()
  const ids = new Map<Element, string>()
  // A repeated ID is ambiguous even if just one of the nodes has visible text.
  for (const element of page.doc.getElementsByTagName('*')) {
    for (const field of idFields[page.platform]) {
      const id = element.getAttribute(field)
      if (!id || id.length > 255 || !(page.platform === 'android' ? androidId : /^[A-Za-z_][\w.-]*$/).test(id))
        continue
      const key = field + ':' + id
      unique.set(key, unique.has(key) ? null : element)
      if (!ids.has(element)) ids.set(element, key)
    }
  }
  return (element: Element) => {
    const key = ids.get(element)
    if (!key || unique.get(key) !== element) return
    const id = key.slice(key.indexOf(':') + 1)
    const owner = element.getAttribute('package')
    if (page.platform === 'android' && owner && !id.startsWith(owner + ':')) return
    return { key, id }
  }
}

const hardLines = (text: string) => text.split(/\r\n?|\n|\u2028|\u2029/).length

function lineCount(element: Element, text: string) {
  const value = element.getAttribute('lineCount') ?? element.getAttribute('line-count')
  if (value && /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value))) return Number(value)
  const breaks = hardLines(text)
  if (breaks > 1) return breaks
  if (/^(?:true|1)$/i.test(element.getAttribute('singleLine') ?? '')) return 1
}

const pageFields = ['activity', 'activityName', 'abilityName', 'pageId', 'pagePath']

function analyze(page: Page) {
  const { doc, image } = page
  const { findings, issue } = inspectLayout(doc, image)
  if (issue) return { issue }
  const { nodes } = layoutNodes(doc, image)
  const identity = identifiers(page)
  const items: Item[] = []
  const byElement = new Map<Element, Item>()
  const indices = new Map<string, number>()
  const apps = new Set<string>()
  const namespaces = new Set<string>()
  const pages = new Map<string, Set<string>>()
  function metadata(element: Element) {
    const resource = element.getAttribute('resource-id')
    if (page.platform === 'android' && resource && androidId.test(resource))
      namespaces.add(resource.split(':')[0])
    for (const field of ['package', 'packageName', 'bundleName', 'bundleId']) {
      const app = element.getAttribute(field)
      if (app) apps.add(app)
    }
    for (const field of pageFields) {
      const value = element.getAttribute(field)
      if (value) {
        if (!pages.has(field)) pages.set(field, new Set())
        pages.get(field)!.add(value)
      }
    }
  }
  metadata(doc.documentElement!)
  const privateNodes = new Set<Element>()
  for (const node of nodes) {
    const { element, parent, sensitive, role, visible } = node
    metadata(element)
    if (sensitive || (parent && privateNodes.has(parent.element)) || /TextArea|SearchField|SearchBar/i.test(role)) {
      privateNodes.add(element)
      continue
    }
    const text = element.getAttribute('text')
    if (!text?.trim() || /^(?:Application|Window|Screen|Root)$/i.test(role)) continue
    if (items.length >= 500) return { issue: 'limit' as const }
    const item: Item = {
      element, box: visible, text, lines: lineCount(element, text), kinds: textIndicators(node, text.trim()),
    }
    const identifier = identity(element)
    if (identifier) {
      item.id = identifier.id
      indices.set(identifier.key, items.length)
    }
    items.push(item)
    byElement.set(element, item)
  }
  if (!items.length) return { issue: 'empty' as const }
  for (const { element, other, kind, box } of findings) {
    const shared = kind === 'overlap' || kind === 'layer'
    // A container is context for overflow, but both peers in a collision
    // are affected regardless of the order of the nodes in the tree.
    for (const source of shared && other ? [element, other] : [element]) {
      const item = byElement.get(source)
      if (!item) continue
      if (!item.kinds.includes(kind)) item.kinds.push(kind)
      if (shared) (item.overlaps ??= []).push(box)
    }
  }
  if (apps.size && page.platform === 'android') {
    for (const [key, index] of indices) {
      if (!apps.has(items[index].id!.split(':')[0])) indices.delete(key)
    }
  }
  return { items, indices, pages, apps: apps.size ? apps : namespaces }
}

export function pairLayouts(first: Page, second: Page): Pair {
  const matches = new Map<number, number>()
  const reject = (issue: NonNullable<Pair['issue']>): Pair =>
    ({ issue, pageConflict: false, first: [], second: [], matches })
  if (first.platform !== second.platform) return reject('app')
  const shape = ({ image }: Page) => Math.sign(image.width - image.height)
  const rotation = (page: Page) => page.doc.documentElement?.getAttribute('rotation')
  const one = rotation(first), two = rotation(second)
  if (shape(first) !== shape(second) || (one && two && one !== two)) return reject('orientation')
  const a = analyze(first), b = analyze(second)
  if (a.issue) return reject(a.issue)
  if (b.issue) return reject(b.issue)
  if (a.apps.size && b.apps.size && (a.apps.size !== b.apps.size || [...a.apps].some(app => !b.apps.has(app))))
    return reject('app')
  const pageConflict = a.apps.size > 1 || b.apps.size > 1 || pageFields.some(field => {
    const left = a.pages.get(field), right = b.pages.get(field)
    return (left && left.size > 1) || (right && right.size > 1) ||
      (left && right && [...left].some(value => !right.has(value)))
  })
  if (!pageConflict) {
    const role = ({ element }: Item) => element.getAttribute('class') || element.tagName
    for (const [key, i] of a.indices) {
      const j = b.indices.get(key)
      if (j !== undefined && role(a.items[i]) === role(b.items[j])) matches.set(i, j)
    }
  }
  return { first: a.items, second: b.items, matches, pageConflict }
}

function normalized([x, y, w, h]: Box, { width, height }: Size) {
  return [x / width, y / height, w / width, h / height].map(value => Math.round(value * 1e6)).join(',')
}

// Literal line breaks are observable even without a rendered line count.
// Wording and character counts never establish a change.
export function compareItems(a: Item, b: Item, firstImage: Size, secondImage: Size) {
  const changed = (...kinds: Kind[]) => kinds.some(kind => a.kinds.includes(kind) !== b.kinds.includes(kind))
  const overlaps = (item: Item, image: Size) =>
    (item.overlaps ?? []).map(box => normalized(box, image)).sort().join(';')
  return {
    wrap: (a.lines !== undefined && b.lines !== undefined && a.lines !== b.lines) ||
      hardLines(a.text) !== hardLines(b.text),
    position: normalized(a.box, firstImage) !== normalized(b.box, secondImage),
    truncation: changed('truncated', 'ellipsis'),
    overflow: changed('overflow', 'scroll'),
    overlap: changed('overlap', 'layer') || overlaps(a, firstImage) !== overlaps(b, secondImage),
  }
}
