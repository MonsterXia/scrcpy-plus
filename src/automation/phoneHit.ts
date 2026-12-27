// SPDX-License-Identifier: MIT
import type { Bounds, PhoneLayout } from './phoneLayout'

type Point = { x: number; y: number }
type Size = { width: number; height: number }
export interface TapFrame extends Size {
  rotation?: number
}

export function compatibleFrame(layout: Size, frame: Size) {
  return [frame.width, frame.height].every(n => Number.isInteger(n) && n > 0 && n <= 16384) &&
    Math.sign(layout.width - layout.height) === Math.sign(frame.width - frame.height) &&
    Math.abs(frame.width / layout.width / (frame.height / layout.height) - 1) <= 0.025
}

export function contains([left, top, right, bottom]: Bounds, { x, y }: Point) {
  return x >= left && x < right && y >= top && y < bottom
}

export function center([left, top, right, bottom]: Bounds): Point {
  return { x: Math.floor((left + right) / 2), y: Math.floor((top + bottom) / 2) }
}

// Outward rounding is appropriate for annotations, but does not prove that
// any particular pixel can reach the control.
export function frameBounds([left, top, right, bottom]: Bounds, layout: Size, frame: Size): Bounds {
  return [
    Math.floor((left * frame.width) / layout.width),
    Math.floor((top * frame.height) / layout.height),
    Math.min(frame.width, Math.ceil((right * frame.width) / layout.width)),
    Math.min(frame.height, Math.ceil((bottom * frame.height) / layout.height)),
  ]
}

export function layoutPoint({ x, y }: Point, layout: Size, frame: Size): Point {
  return { x: (x * layout.width) / frame.width, y: (y * layout.height) / frame.height }
}

// AndroidMirror rounds normalized input to a video pixel. PositionMapper
// applies the video-to-display matrix and truncates to integer touch points.
export function androidTouch(position: Point, video: Size, display: Size): Point {
  // PositionMapper skips the entire matrix only when both dimensions
  // match. Even an unchanged axis can lose a pixel after truncation.
  const transform = video.width !== display.width || video.height !== display.height
  function axis(value: number, from: number, to: number) {
    const pixel = Math.min(from - 1, Math.round(value * from))
    return transform ? Math.trunc(to * (1 / from) * pixel) : pixel
  }
  return { x: axis(position.x, video.width, display.width), y: axis(position.y, video.height, display.height) }
}

function touchPoint(position: Point, layout: PhoneLayout, frame: TapFrame): Point {
  const x = position.x / frame.width, y = position.y / frame.height
  const { width, height } = layout
  switch (layout.platform) {
    case 'android':
      return androidTouch({ x, y }, frame, layout)
    case 'harmony':
      return { x: Math.min(width - 1, Math.round(x * width)), y: Math.min(height - 1, Math.round(y * height)) }
    case 'ios': {
      // WDA accepts fractional points. Undo the rotation after applying the
      // same digitizer edge clamp as IosMirror, back in the oriented layout.
      const bounded = (value: number, size: number, reversed: boolean) =>
        reversed ? size - Math.min(size - 1, size - value) : Math.min(size - 1, value)
      return {
        x: bounded(x * width, width, frame.rotation === 90 || frame.rotation === 180),
        y: bounded(y * height, height, frame.rotation === 180 || frame.rotation === 270),
      }
    }
  }
}

// A control tap has just one proposed frame pixel. Never search nearby
// pixels or fall back to coordinates when a center cannot be verified.
export function projectedTap(layout: PhoneLayout, frame: TapFrame, index: number, mode: 'single' | 'sync' = 'single') {
  const bounds = layout.controls[index]?.bounds
  if (!bounds || !layout.hitboxes || !compatibleFrame(layout, frame)) return 'unreachable'
  const original = center(bounds)
  const projected = frameBounds(bounds, layout, frame)
  const position = center(projected)
  if (!contains(projected, position)) return 'unreachable'
  const point = touchPoint(position, layout, frame)
  const checks = [original, layoutPoint(position, layout, frame), point]
  if (mode === 'sync' && layout.platform === 'android') {
    // Synchronized taps also require the nearest video pixel to the
    // original display center to be unambiguous, even at half-pixel ties.
    const sx = frame.width / layout.width, sy = frame.height / layout.height
    checks.push({ x: Math.round(original.x * sx) / sx, y: Math.round(original.y * sy) / sy })
  }
  if (!checks.every(p => contains(bounds, p))) return 'unreachable'
  for (const other of layout.hitboxes) {
    if (other === bounds) continue
    if (checks.some(p => contains(other, p)) || contains(frameBounds(other, layout, frame), position))
      return 'ambiguous'
  }
  return { position, point }
}
