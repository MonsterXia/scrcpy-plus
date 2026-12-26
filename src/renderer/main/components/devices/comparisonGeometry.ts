// SPDX-License-Identifier: MIT
export interface View { zoom: number; x: number; y: number }
export interface Size { width: number; height: number }
export const whole: View = { zoom: 1, x: 0.5, y: 0.5 }

export function fitImage(frame: Size, area: Size) {
  const scale = Math.min(area.width / frame.width, area.height / frame.height)
  return { width: frame.width * scale, height: frame.height * scale }
}

// All panes share a relative center on the bitmap, independent of letterboxing.
export function pan(view: View, x: number, y: number) {
  const edge = 0.5 / view.zoom
  const clamp = (n: number) => Math.max(edge, Math.min(1 - edge, n))
  return { zoom: view.zoom, x: clamp(view.x + x), y: clamp(view.y + y) }
}

export function zoomAt(view: View, factor: number, dx = 0, dy = 0) {
  const zoom = Math.max(1, Math.min(8, view.zoom * factor))
  const shift = 1 / view.zoom - 1 / zoom
  return pan({ ...view, zoom }, dx * shift, dy * shift)
}

export function imagePoint(view: View, area: Size, image: Size, x: number, y: number) {
  if (!image.width || !image.height) return
  const dx = (x - area.width / 2) / image.width
  const dy = (y - area.height / 2) / image.height
  const u = view.x + dx / view.zoom, v = view.y + dy / view.zoom
  if (u < 0 || u > 1 || v < 0 || v > 1) return
  return { dx, dy }
}
