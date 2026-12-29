// SPDX-License-Identifier: MIT
import type { PaneLayout } from 'common/mergedPane'
import { minimumFrameTileWidth, mirrorTileGap as gap } from 'common/mirrorFrame'

// WebContentsViews are rectangular, not clipped by their siblings. Leave the
// AppKit strip above each row in the gap instead of covering the previous row.
export function paneGeometry(layout: PaneLayout, ratios: number[], inset: number) {
  const count = ratios.length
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
