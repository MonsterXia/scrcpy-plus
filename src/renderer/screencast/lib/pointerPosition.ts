// SPDX-License-Identifier: MIT

function positiveLength(value: number) {
  return Number.isFinite(value) && value > 0
}

function devicePixel(offset: number, length: number, pixels: number) {
  const fraction = Math.max(0, Math.min(1, offset / length))
  return Math.min(pixels - 1, Math.round(fraction * pixels))
}

export function pointerPosition(
  canvas: HTMLCanvasElement,
  display: { width: number; height: number } | null | undefined,
  event: Pick<PointerEvent, 'clientX' | 'clientY'>
) {
  if (
    !display ||
    !Number.isInteger(display.width) || display.width < 1 ||
    !Number.isInteger(display.height) || display.height < 1 ||
    !positiveLength(canvas.width) || !positiveLength(canvas.height) ||
    !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)
  ) return null

  const box = canvas.getBoundingClientRect()
  if (
    !positiveLength(box.width) || !positiveLength(box.height) ||
    !Number.isFinite(box.x) || !Number.isFinite(box.y)
  ) return null

  // Keep the fitting axis exact, including the full box width for equal aspects.
  const frameAspect = canvas.width / canvas.height
  let { width, height } = box
  if (frameAspect < box.width / box.height) {
    width = height * frameAspect
  } else {
    height = width * (canvas.height / canvas.width)
  }
  const left = box.x + (box.width - width) / 2
  const top = box.y + (box.height - height) / 2

  return {
    pointerX: devicePixel(event.clientX - left, width, display.width),
    pointerY: devicePixel(event.clientY - top, height, display.height),
  }
}
