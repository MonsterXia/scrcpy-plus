// SPDX-License-Identifier: MIT
import { DOMParser, type Document } from '@xmldom/xmldom'

export function parseLayoutXml(source: string): Document {
  return new DOMParser().parseFromString(source, 'text/xml')
}

const corners = /^\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$/

export function prepareLayoutElements(document: Document): void {
  // The DOM collection is live. Snapshot it before setting attributes or adding
  // text so the parser does not rescan the hierarchy after each mutation.
  const elements = Array.from(document.getElementsByTagName('*'))
  for (const element of elements) {
    const match = corners.exec(element.getAttribute('bounds') ?? '')
    if (match) {
      const [x, y, right, bottom] = match.slice(1).map(Number)
      element.setAttribute('x', String(x))
      element.setAttribute('y', String(y))
      element.setAttribute('width', String(right - x))
      element.setAttribute('height', String(bottom - y))
    }
    if (!element.firstChild) {
      const label = element.getAttribute('text')
      if (label) element.appendChild(document.createTextNode(label))
    }
  }
}
