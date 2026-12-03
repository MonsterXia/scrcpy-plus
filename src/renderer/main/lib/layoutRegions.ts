// SPDX-License-Identifier: MIT
import type { Document, Element } from '@xmldom/xmldom'
import { colorPrimary } from 'common/theme'

type Rect = [x: number, y: number, width: number, height: number]

function region(element: Element): Rect | undefined {
  const left = element.getAttribute('x')
  const top = element.getAttribute('y')
  const width = element.getAttribute('width')
  const height = element.getAttribute('height')
  if (left && top && width && height) {
    return [Number(left), Number(top), Number(width), Number(height)]
  }
}

export function layoutElementAt(document: Document, x: number, y: number) {
  let selected = document.documentElement
  // Retain the inspector's initial one-million-by-one-million search area.
  let smallestArea = 1e12
  for (const element of document.getElementsByTagName('*')) {
    const rect = region(element)
    if (!rect) continue
    const [left, top, width, height] = rect
    if (left <= x && x < left + width && top <= y && y < top + height) {
      const area = width * height
      if (area <= smallestArea) {
        smallestArea = area
        selected = element
      }
    }
  }
  return selected
}

export function drawLayoutBorders(
  ctx: CanvasRenderingContext2D,
  document: Document
) {
  ctx.strokeStyle = colorPrimary
  ctx.lineWidth = 2
  for (const element of document.getElementsByTagName('*')) {
    const rect = region(element)
    if (rect) ctx.strokeRect(...rect)
  }
}

export function highlightLayoutElement(
  ctx: CanvasRenderingContext2D,
  element: Element
) {
  ctx.fillStyle = 'rgba(147,196,125,.55)'
  const rect = region(element)
  if (rect) ctx.fillRect(...rect)
}
