// SPDX-License-Identifier: MIT
import { DOMImplementation, type Element } from '@xmldom/xmldom'
import type { IosWdaSnapshot } from 'common/iosWdaTools'

// Keep WDA screen points and original row indices. Device strings are data,
// never XML markup. No screenshot, name or hierarchy leaves this renderer.
export function iosInspection(snapshot: IosWdaSnapshot) {
  const { screenWidth: width, screenHeight: height, elements } = snapshot
  const doc = new DOMImplementation().createDocument(null, 'Screen', null)
  const root = doc.documentElement!
  const rows = new Map<Element, number>()
  const parents = [root]
  if (!elements?.length || elements.length > 10000 ||
      ![width, height, snapshot.width, snapshot.height].every(n => Number.isFinite(n) && n > 0) ||
      Math.abs(width / height - snapshot.width / snapshot.height) > 0.01) return
  root.setAttribute('screenWidth', String(width))
  root.setAttribute('screenHeight', String(height))
  for (const [i, item] of elements.entries()) {
    const { depth, rect } = item
    if (!Number.isInteger(depth) || depth < 0 || depth >= parents.length || depth > 128) return
    const node = doc.createElement('node')
    const role = item.type.replace(/^XCUIElementType/, '')
    node.setAttribute('class', role)
    if (item.incomplete || item.availabilityUnknown) node.setAttribute('incomplete', 'true')
    if (item.visible !== undefined) node.setAttribute('visible', String(item.visible))
    if (item.enabled !== undefined) node.setAttribute('enabled', String(item.enabled))
    if (role === 'SecureTextField') node.setAttribute('password', 'true')
    else {
      if (item.label) node.setAttribute('text', item.label)
      if (item.name) node.setAttribute('description', item.name)
    }
    if (rect) {
      for (const [key, value] of Object.entries(rect)) node.setAttribute(key, String(value))
    }
    parents[depth].appendChild(node)
    parents.length = depth + 1
    parents.push(node)
    rows.set(node, i)
  }
  return { doc, rows, image: { width, height, url: 'data:image/png;base64,' + snapshot.png } }
}
