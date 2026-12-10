// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import isStr = require('./isStr')

function segment(node: Node): string {
  switch (node.nodeType) {
    case Node.ELEMENT_NODE: return (node as Element).localName
    case Node.ATTRIBUTE_NODE: return '@' + node.nodeName
    case Node.TEXT_NODE:
    case Node.CDATA_SECTION_NODE: return 'text()'
    case Node.PROCESSING_INSTRUCTION_NODE: return 'processing-instruction()'
    case Node.COMMENT_NODE: return 'comment()'
    default: return ''
  }
}

function elementIndex(element: Element): string {
  const parent = element.parentNode as ParentNode | null
  if (!parent) return ''
  const siblings = parent.children
  let count = 0
  let position = 0
  for (let i = 0; i < siblings.length; i++) {
    if (siblings[i].localName === element.localName) {
      count++
      if (siblings[i] === element) position = count
    }
  }
  return count > 1 ? '[' + position + ']' : ''
}

function xpath(xpath: string): HTMLElement[]
function xpath(node: ChildNode, optimized?: boolean): string
function xpath(input: string | ChildNode, optimized = false): HTMLElement[] | string {
  if (isStr(input)) {
    const matches = document.evaluate(input, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null)
    const result: HTMLElement[] = []
    for (let i = 0; i < matches.snapshotLength; i++) result.push(matches.snapshotItem(i) as HTMLElement)
    return result
  }
  if (input.nodeType === Node.DOCUMENT_NODE) return '/'
  let node: Node | null = input
  const path: string[] = []
  let elementsById: Map<string, Element | null> | undefined
  while (node && node.nodeType !== Node.DOCUMENT_NODE) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      const element = node as Element
      const id = optimized && element.getAttribute('id')
      if (id && element.ownerDocument) {
        const quote = id.includes('"') ? "'" : '"'
        if (!id.includes(quote)) {
          if (!elementsById) {
            elementsById = new Map()
            for (const candidate of Array.from(element.ownerDocument.getElementsByTagName('*'))) {
              const value = candidate.getAttribute('id')
              if (value) elementsById.set(value, elementsById.has(value) ? null : candidate)
            }
          }
          if (elementsById.get(id) === element) {
            path.unshift('//*[@id=' + quote + id + quote + ']')
            return path.join('/')
          }
        }
      }
      path.unshift(element.localName + elementIndex(element))
    } else {
      path.unshift(segment(node))
    }
    node = node.parentNode
  }
  return '/' + path.join('/')
}

export = xpath
