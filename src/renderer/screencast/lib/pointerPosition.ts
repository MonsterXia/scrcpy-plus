// SPDX-License-Identifier: MIT
import { validRegion } from './crop'

function positiveLength(value: number) {
  return Number.isFinite(value) && value > 0
}

function frameLayout(canvas: HTMLCanvasElement) {
  if (!positiveLength(canvas.width) || !positiveLength(canvas.height)) return null
  const crop = canvas.dataset?.crop
  let source
  if (crop !== undefined) {
    if (!/^\d+(?:,\d+){5}$/.test(crop)) return null
    const [w, h, left, top, width, height] = crop.split(',').map(Number)
    source = { left, top, width, height }
    if (w !== canvas.width || h !== canvas.height || !validRegion(canvas, source)) return null
  }

  const box = canvas.getBoundingClientRect()
  const originX = box.x ?? box.left, originY = box.y ?? box.top
  if (
    !positiveLength(box.width) || !positiveLength(box.height) ||
    !Number.isFinite(originX) || !Number.isFinite(originY)
  ) return null

  // CSS object-view-box changes the aspect used by object-fit: contain.
  // Keep the fitting axis exact, including the full box width for equal aspects.
  const frame = source ?? canvas
  const frameAspect = frame.width / frame.height
  let { width, height } = box
  if (frameAspect < box.width / box.height) {
    width = height * frameAspect
  } else {
    height = width * (frame.height / frame.width)
  }
  const left = originX + (box.width - width) / 2
  const top = originY + (box.height - height) / 2
  return { source, rect: { left, top, width, height } }
}

export function frameRect(canvas: HTMLCanvasElement) {
  return frameLayout(canvas)?.rect ?? null
}

// Clamp to the last included pixel before downstream rounding. Harmony's
// physical touch grid can have more pixels than the decoded frame.
function cropAxis(value: number, start: number, span: number, total: number, pixels: number) {
  const first = Math.ceil(start * pixels / total)
  const last = Math.ceil((start + span) * pixels / total) - 1
  if (first > last) return null
  return Math.max(first / pixels, Math.min(last / pixels, (start + value * span) / total))
}

// Only an existing gesture may run past a frame edge.
export function framePoint(
  canvas: HTMLCanvasElement,
  event: Pick<PointerEvent, 'clientX' | 'clientY'>,
  clamp = false,
  display: { width: number; height: number } = canvas,
) {
  if (canvas.dataset?.cropEditing !== undefined || canvas.dataset?.cropDisplay === '' ||
    !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return null
  const layout = frameLayout(canvas)
  if (!layout) return null
  const { source, rect } = layout
  const x = (event.clientX - rect.left) / rect.width
  const y = (event.clientY - rect.top) / rect.height
  if (!clamp && (x < 0 || x >= 1 || y < 0 || y >= 1)) return null
  if (source) {
    const px = cropAxis(x, source.left, source.width, canvas.width, display.width)
    const py = cropAxis(y, source.top, source.height, canvas.height, display.height)
    return px === null || py === null ? null : { x: px, y: py }
  }
  return { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) }
}

export function pointerPosition(
  canvas: HTMLCanvasElement,
  display: { width: number; height: number } | null | undefined,
  event: Pick<PointerEvent, 'clientX' | 'clientY'>,
  clamp = true,
) {
  if (
    !display ||
    !Number.isInteger(display.width) || display.width < 1 ||
    !Number.isInteger(display.height) || display.height < 1
  ) return null
  const point = framePoint(canvas, event, clamp, display)
  if (!point) return null
  return {
    pointerX: Math.min(display.width - 1, Math.round(point.x * display.width)),
    pointerY: Math.min(display.height - 1, Math.round(point.y * display.height)),
  }
}
