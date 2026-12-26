// SPDX-License-Identifier: MIT
export type Tool = 'arrow' | 'box' | 'text' | 'mask'
export type Point = { x: number; y: number }
export type Mark = { tool: Tool; from: Point; to: Point; text?: string; turn?: number }
type Size = { width: number; height: number }

export function rotatedSize({ width, height }: Size, turn: number) {
  return turn % 2 ? { width: height, height: width } : { width, height }
}

// All edits live in source pixels. CSS zoom and monitor scale only affect the DOM rect.
export function unrotate({ x, y }: Point, { width, height }: Size, turn: number) {
  switch (turn) {
    case 1: return { x: y, y: height - x }
    case 2: return { x: width - x, y: height - y }
    case 3: return { x: width - y, y: x }
    default: return { x, y }
  }
}

export function sourcePoint(client: Point, rect: DOMRect, size: Size, turn: number) {
  const view = rotatedSize(size, turn)
  const scale = (n: number, dimension: number) => Math.max(0, Math.min(1, n)) * dimension
  return unrotate({
    x: scale((client.x - rect.left) / rect.width, view.width),
    y: scale((client.y - rect.top) / rect.height, view.height),
  }, size, turn)
}

function draw(ctx: CanvasRenderingContext2D, mark: Mark, unit: number) {
  const { tool, from, to } = mark
  const left = Math.floor(Math.min(from.x, to.x))
  const top = Math.floor(Math.min(from.y, to.y))
  const width = Math.ceil(Math.max(from.x, to.x)) - left
  const height = Math.ceil(Math.max(from.y, to.y)) - top
  if (tool === 'mask') {
    // Integral bounds and a solid source cover even partially selected edge pixels.
    ctx.fillStyle = '#000'
    ctx.fillRect(left, top, width, height)
    return
  }
  ctx.lineJoin = ctx.lineCap = 'round'
  ctx.lineWidth = unit
  ctx.strokeStyle = ctx.fillStyle = '#ff3636'
  if (tool === 'box') ctx.strokeRect(left, top, width, height)
  if (tool === 'text' && mark.text) {
    ctx.save()
    ctx.translate(from.x, from.y)
    ctx.rotate(-(mark.turn ?? 0) * Math.PI / 2)
    ctx.font = 'bold ' + unit * 7 + 'px system-ui'
    ctx.textBaseline = 'top'
    ctx.strokeStyle = 'white'
    ctx.strokeText(mark.text, 0, 0)
    ctx.fillText(mark.text, 0, 0)
    ctx.restore()
  }
  if (tool === 'arrow') {
    const angle = Math.atan2(to.y - from.y, to.x - from.x)
    const head = Math.min(unit * 5, Math.hypot(to.x - from.x, to.y - from.y) * 0.45)
    ctx.beginPath()
    ctx.moveTo(from.x, from.y)
    ctx.lineTo(to.x, to.y)
    for (const side of [-0.55, 0.55]) {
      ctx.moveTo(to.x, to.y)
      ctx.lineTo(to.x - head * Math.cos(angle + side), to.y - head * Math.sin(angle + side))
    }
    ctx.stroke()
  }
}

export function paint(canvas: HTMLCanvasElement, image: HTMLImageElement, marks: Mark[], turn: number) {
  const size = { width: image.naturalWidth, height: image.naturalHeight }
  const view = rotatedSize(size, turn)
  if (canvas.width !== view.width) canvas.width = view.width
  if (canvas.height !== view.height) canvas.height = view.height
  const ctx = canvas.getContext('2d')!
  ctx.resetTransform()
  ctx.clearRect(0, 0, view.width, view.height)
  // Exact quarter turns avoid antialiasing a fractional transform at mask boundaries.
  if (turn === 1) ctx.setTransform(0, 1, -1, 0, view.width, 0)
  if (turn === 2) ctx.setTransform(-1, 0, 0, -1, view.width, view.height)
  if (turn === 3) ctx.setTransform(0, -1, 1, 0, 0, view.height)
  ctx.drawImage(image, 0, 0)
  const unit = Math.max(2, Math.min(size.width, size.height) / 165)
  for (const mark of marks) draw(ctx, mark, unit)
  ctx.resetTransform()
}
