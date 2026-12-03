// SPDX-License-Identifier: MIT
/* module
 * env: browser
 * since: 1.25.0
 * callMode: legacy
 */
import toEl = require('./toEl')
import isStr = require('./isStr')
import h = require('./h')
import each = require('./each')

// Based on morphdom (https://github.com/patrick-steele-idem/morphdom).
const elementType = 1
const textType = 3
const commentType = 8

function morphDom(from: Node, to: Node | string): Node {
  const target = isStr(to) ? toEl(to) : to
  let result = from
  const kind = from.nodeType
  if (kind !== target.nodeType) {
    result = target
  } else if (kind === elementType && from.nodeName !== target.nodeName) {
    result = h(target.nodeName)
    for (let child = from.firstChild; child;) {
      const next = child.nextSibling
      result.appendChild(child)
      child = next
    }
  } else if (kind === textType || kind === commentType) {
    updateValue(from, target)
    return from
  }

  if (result !== target) morphElement(result as Element, target as Element)
  if (from.parentNode) from.parentNode.replaceChild(result, from)
  return result
}

function updateValue(from: Node, to: Node): void {
  if (from.nodeValue !== to.nodeValue) from.nodeValue = to.nodeValue
}

function morphElement(from: Element, to: Element): void {
  each(to.attributes, ({ name, value }) => {
    if (from.getAttribute(name) !== value) from.setAttribute(name, value)
  })
  const removed: string[] = []
  each(from.attributes, ({ name }) => {
    if (to.getAttribute(name) === null) removed.push(name)
  })
  for (const name of removed) from.removeAttribute(name)

  let current = from.firstChild
  for (let wanted = to.firstChild; wanted;) {
    const nextWanted = wanted.nextSibling
    let reused = false
    while (current) {
      const next = current.nextSibling
      if (reconcile(current, wanted)) {
        current = next
        reused = true
        break
      }
      from.removeChild(current)
      current = next
    }
    if (!reused) from.appendChild(wanted)
    wanted = nextWanted
  }
  while (current) {
    const next = current.nextSibling
    from.removeChild(current)
    current = next
  }
}

function reconcile(from: Node, to: Node): boolean {
  const kind = from.nodeType
  if (kind !== to.nodeType) return false
  if (kind === elementType && from.nodeName === to.nodeName) {
    morphElement(from as Element, to as Element)
    return true
  }
  if (kind === textType || kind === commentType) {
    updateValue(from, to)
    return true
  }
  return false
}

export = morphDom
