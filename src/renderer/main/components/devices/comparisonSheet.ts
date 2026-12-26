// SPDX-License-Identifier: MIT
import { fitImage } from './comparisonGeometry'

export interface SheetItem {
  name: string
  note: string
  png?: Uint8Array
}

export function wrapCaption(text: string, width: number, measure: (text: string) => number) {
  const lines: string[] = []
  let line = ''
  for (const { segment } of new Intl.Segmenter().segment(text.trim())) {
    if (line && measure(line + segment) > width) {
      lines.push(line)
      line = ''
    }
    line += segment
  }
  if (line) lines.push(line)
  return lines
}

// Decode one source at a time. The resulting PNG is both the preview and the
// entire export, independent of the current zoom, device names and host paths.
export async function renderSheet(items: SheetItem[], missing: string, signal: AbortSignal) {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!
  const width = 800, height = 1700, gap = 32
  const title = 'bold 36px system-ui, sans-serif'
  const body = '30px system-ui, sans-serif'
  const measure = (s: string) => ctx.measureText(s).width
  const captions = items.map(item => {
    ctx.font = title
    const names = wrapCaption(item.name, width, measure)
    ctx.font = body
    const notes = wrapCaption(item.note, width, measure)
    return { names, notes }
  })
  const top = gap * 2 + Math.max(...captions.map(c => c.names.length * 48 + c.notes.length * 42))
  canvas.width = (width + gap) * items.length + gap
  canvas.height = top + height + gap
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.textBaseline = 'top'
  for (const [index, item] of items.entries()) {
    signal.throwIfAborted()
    const left = gap + (width + gap) * index
    let y = gap
    ctx.font = title
    ctx.fillStyle = '#182132'
    for (const line of captions[index].names) {
      ctx.fillText(line, left, y)
      y += 48
    }
    ctx.font = body
    ctx.fillStyle = '#44536a'
    for (const line of captions[index].notes) {
      ctx.fillText(line, left, y)
      y += 42
    }
    ctx.fillStyle = '#eff2f6'
    ctx.fillRect(left, top, width, height)
    if (!item.png) {
      ctx.fillStyle = '#44536a'
      ctx.fillText(missing, left + gap, top + gap)
      continue
    }
    const image = await createImageBitmap(new Blob([new Uint8Array(item.png)], { type: 'image/png' }))
    try {
      signal.throwIfAborted()
      const size = fitImage(image, { width, height })
      ctx.drawImage(image, left + (width - size.width) / 2, top, size.width, size.height)
    } finally {
      image.close()
    }
  }
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value =>
    value ? resolve(value) : reject(Error('PNG encoding failed')), 'image/png'))
  signal.throwIfAborted()
  return blob
}
