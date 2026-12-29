// SPDX-License-Identifier: MIT
import type { PaneLayout } from 'common/mergedPane'
import { minimumFrameTileWidth, mirrorTileGap as gap } from 'common/mirrorFrame'

// WebContentsViews are rectangular, not clipped by their siblings. Leave the
// AppKit strip above each row in the gap instead of covering the previous row.
export function paneGeometry(layout: PaneLayout, ratios: number[], inset: number, primary = -1) {
  const count = ratios.length
  if (primary >= 0 && primary < count && count > 1) return spotlightGeometry(count, primary, inset)
  const columns = layout === 'grid' ? Math.ceil(Math.sqrt(count)) : layout === 'column' ? 1 : count
  const rows = Math.ceil(count / columns)
  const horizontal = (columns - 1) * gap
  const vertical = (rows - 1) * (gap + inset)
  const minimumWidth = columns * minimumFrameTileWidth + horizontal
  const minimumHeight = rows * 132 + vertical
  const total = ratios.reduce((a, b) => a + b, 0)
  const smallestFirst = layout === 'row' ? [...ratios].sort((a, b) => a - b) : []
  return {
    minimumWidth, minimumHeight,
    rectangles(width: number, height: number) {
      const space = Math.max(columns, width - horizontal)
      const rowHeight = Math.max(rows, height - vertical) / rows
      // Fix only undersized panes at the toolbar minimum, then divide the
      // remainder by aspect ratio. Crossing a minimum must not move a seam.
      const min = Math.min(minimumFrameTileWidth, space / columns)
      let free = space, weight = total
      for (const ratio of smallestFirst) {
        if (ratio * free >= min * weight || weight <= ratio) break
        free -= min
        weight -= ratio
      }
      let sum = 0
      const edge = (i: number) => Math.round(layout === 'row' ? sum : i * space / columns)
      return ratios.map((ratio, index) => {
        const col = index % columns
        const row = Math.floor(index / columns)
        const left = edge(col)
        const top = Math.round(rowHeight * row)
        sum += Math.max(min, ratio * free / weight)
        return {
          x: col * gap + left, y: row * (gap + inset) + top - inset,
          width: Math.max(1, edge(col + 1) - left),
          height: Math.round(rowHeight * (row + 1)) - top + inset,
        }
      })
    },
  }
}

function spotlightGeometry(count: number, primary: number, inset: number) {
  const columns = Math.ceil((count - 1) / 4)
  const rows = Math.ceil((count - 1) / columns)
  const vertical = gap + inset
  return {
    minimumWidth: 328 + columns * (gap + 160),
    minimumHeight: Math.max(300, rows * 132 + (rows - 1) * vertical),
    rectangles(width: number, height: number) {
      const strip = Math.min(Math.floor(width / 2), Math.max(columns * (gap + 160), Math.round(width * 0.3)))
      const large = width - strip
      const cell = count === 2 ? Math.round(height / 2) : (height - vertical * (rows - 1)) / rows
      const top = count === 2 ? Math.floor((height - cell) / 2) : 0
      let next = 0
      return Array.from({ length: count }, (_, index) => {
        if (index === primary) return { x: 0, y: -inset, width: large, height: height + inset }
        const col = Math.floor(next / rows), row = next++ % rows
        const left = Math.round(strip * col / columns)
        return {
          x: large + left + gap,
          y: top + Math.round(row * cell) + row * vertical - inset,
          width: Math.max(1, Math.round(strip * (col + 1) / columns) - left - gap),
          height: Math.max(1, Math.round((row + 1) * cell) - Math.round(row * cell)) + inset,
        }
      })
    },
  }
}
