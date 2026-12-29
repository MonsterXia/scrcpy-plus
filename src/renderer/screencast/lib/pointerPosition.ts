// SPDX-License-Identifier: MIT

function positiveLength(value: number) {
  return Number.isFinite(value) && value > 0
}

// CSS object-fit: contain. Only an existing gesture may run past a frame edge.
export function framePoint(
  canvas: HTMLCanvasElement,
  event: Pick<PointerEvent, 'clientX' | 'clientY'>,
  clamp = false,
) {
  if (
    !positiveLength(canvas.width) || !positiveLength(canvas.height) ||
    !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)
  ) return null

  const box = canvas.getBoundingClientRect()
  const originX = box.x ?? box.left, originY = box.y ?? box.top
  if (
    !positiveLength(box.width) || !positiveLength(box.height) ||
    !Number.isFinite(originX) || !Number.isFinite(originY)
  ) return null

  // Keep the fitting axis exact, including the full box width for equal aspects.
  const frameAspect = canvas.width / canvas.height
  let { width, height } = box
  if (frameAspect < box.width / box.height) {
    width = height * frameAspect
  } else {
    height = width * (canvas.height / canvas.width)
  }
  const left = originX + (box.width - width) / 2
  const top = originY + (box.height - height) / 2
  const x = (event.clientX - left) / width
  const y = (event.clientY - top) / height
  if (!clamp && (x < 0 || x >= 1 || y < 0 || y >= 1)) return null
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
  const point = framePoint(canvas, event, clamp)
  if (!point) return null
  return {
    pointerX: Math.min(display.width - 1, Math.round(point.x * display.width)),
    pointerY: Math.min(display.height - 1, Math.round(point.y * display.height)),
  }
}
