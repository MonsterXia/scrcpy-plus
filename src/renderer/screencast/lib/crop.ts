// SPDX-License-Identifier: MIT
export interface Region { left: number; top: number; width: number; height: number }
type Size = Pick<Region, 'width' | 'height'>
type Point = Pick<Region, 'left' | 'top'>

export function validRegion(frame: Size, region: Region) {
  const { left, top, width, height } = region
  return [left, top, width, height].every(Number.isInteger) && left >= 0 && top >= 0 &&
    width >= 1 && height >= 1 && left + width <= frame.width && top + height <= frame.height
}

export function selection(start: Point, end: Point): Region {
  return { left: Math.min(start.left, end.left), top: Math.min(start.top, end.top),
    width: Math.abs(end.left - start.left), height: Math.abs(end.top - start.top) }
}

export function zoomIn(region: Region): Region {
  const width = Math.max(1, Math.floor(region.width / 2))
  const height = Math.max(1, Math.floor(region.height / 2))
  return { left: region.left + Math.floor((region.width - width) / 2),
    top: region.top + Math.floor((region.height - height) / 2), width, height }
}

// Only the CSS view changes. Device capture, comparison and recordings
// continue reading the complete, unmodified canvas backing store.
export function displayCrop(canvas: HTMLCanvasElement, region?: Region) {
  if (!region) {
    canvas.style.removeProperty('object-view-box')
    delete canvas.dataset.crop
    return
  }
  const { width: w, height: h } = canvas
  const { left, top, width, height } = region
  const edges = [top / h, (w - left - width) / w, (h - top - height) / h, left / w]
  canvas.style.setProperty('object-view-box', 'inset(' + edges.map(edge => edge * 100 + '%').join(' ') + ')')
  canvas.dataset.crop = [w, h, left, top, width, height].join(',')
}
