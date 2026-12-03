// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import root = require('./root')

interface Options {
  display?: boolean
  visibility?: boolean
  opacity?: boolean
  size?: boolean
  viewport?: boolean
  overflow?: boolean
}

const styleOf: typeof getComputedStyle = root.getComputedStyle
const doc: Document = root.document
type Edges = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>

function outside(rect: Edges, clip: Edges): boolean {
  return rect.left > clip.right || rect.top > clip.bottom || rect.right < clip.left || rect.bottom < clip.top
}

function isHidden(el: Element, options: Options = {}): boolean {
  const style = styleOf(el)
  const checkDisplay = options.display === undefined || options.display
  const checkAncestors = el.tagName === 'BODY' || el.tagName === 'HTML' || style.position === 'fixed'
  if (checkDisplay && (checkAncestors ? style.display === 'none' : (el as HTMLElement).offsetParent === null)) return true
  if (options.visibility && style.visibility === 'hidden') return true
  if (options.opacity && style.opacity === '0') return true
  if (options.opacity || (checkDisplay && checkAncestors)) {
    for (let parent = el.parentElement; parent; parent = parent.parentElement) {
      const computed = styleOf(parent)
      if (checkDisplay && checkAncestors && computed.display === 'none') return true
      if (options.opacity && computed.opacity === '0') return true
    }
  }

  const rect = el.getBoundingClientRect()
  if (options.size && (rect.width === 0 || rect.height === 0)) return true
  if (options.viewport) {
    const viewport = doc.documentElement
    return outside(rect, { left: 0, top: 0, right: viewport.clientWidth, bottom: viewport.clientHeight })
  }
  if (options.overflow) {
    for (let parent = el.parentElement; parent; parent = parent.parentElement) {
      const overflow = styleOf(parent).overflow
      if ((overflow === 'hidden' || overflow === 'scroll') && outside(rect, parent.getBoundingClientRect())) return true
    }
  }
  return false
}

export = isHidden
