// SPDX-License-Identifier: MIT
import { t } from 'common/util'
import type { Picture } from './ComparisonViewport'

// One fictional receipt, with visible differences in spacing and corner radius.
// Draw at twice the layout resolution so labels remain sharp when zoomed in.
const layouts = [
  { name: 'Android', accent: '#00685c', tint: '#d1f4e5', radius: 14, offset: 0 },
  { name: 'HarmonyOS', accent: '#225abc', tint: '#dfedff', radius: 24, offset: 16 },
  { name: 'iOS', accent: '#853363', tint: '#fce1ee', radius: 20, offset: 32 },
]

async function receipt({ name, accent, tint, radius, offset }: typeof layouts[number]): Promise<Picture> {
  const canvas = document.createElement('canvas')
  canvas.width = 720
  canvas.height = 1440
  const ctx = canvas.getContext('2d')!
  ctx.scale(2, 2)
  function box(x: number, y: number, width: number, height: number, r: number, color: string) {
    ctx.beginPath()
    ctx.roundRect(x, y, width, height, r)
    ctx.fillStyle = color
    ctx.fill()
  }
  function label(text: string, x: number, y: number, size: number, color: string,
    weight = 600, align: CanvasTextAlign = 'left') {
    ctx.font = weight + ' ' + size + 'px system-ui, sans-serif'
    ctx.fillStyle = color
    ctx.textAlign = align
    ctx.fillText(text, x, y)
  }

  const ink = '#182333'
  box(0, 0, 360, 720, 0, '#f1f3f7')
  box(0, 0, 360, 195, 0, accent)
  label(t('compareDemoMark'), 24, 46, 20, 'white')
  label(t('compareDemoOrder'), 24, 110, 36, 'white', 750)
  // Takeaway cup and lid
  ctx.save()
  ctx.translate(288, 76)
  ctx.rotate(0.16)
  box(-26, -20, 52, 66, 9, 'white')
  box(-32, -28, 64, 12, 5, tint)
  box(-23, -36, 46, 9, 4, 'white')
  box(-26, -5, 52, 32, 0, tint)
  box(-8, 3, 16, 16, 8, accent)
  ctx.restore()

  box(16, 150, 328, 286, radius, 'white')
  label(t('compareDemoReady'), 36, 201, 26, accent, 700)
  label(t('compareDemoTea'), 36, 262, 20, ink, 500)
  label('¥16', 324, 262, 20, ink, 500, 'right')
  label(t('compareDemoCake'), 36, 308, 20, ink, 500)
  label('¥8', 324, 308, 20, ink, 500, 'right')
  box(36, 340, 288, 2, 0, '#e4e9f2')
  label(t('compareDemoTotal'), 36, 395, 24, ink)
  label('¥24', 324, 395, 30, ink, 750, 'right')

  const top = 458 + offset
  box(16, top, 328, 150, radius, tint)
  label(t('compareDemoCode'), 180, top + 44, 20, accent, 600, 'center')
  label('A126', 180, top + 110, 54, accent, 750, 'center')
  label(name, 180, 688, 20, '#556378', 600, 'center')

  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
    value => value ? resolve(value) : reject(Error('Sample encoding failed')), 'image/png'))
  const metadata = { width: canvas.width, height: canvas.height }
  return { id: name, name, shot: { metadata, png: new Uint8Array(await blob.arrayBuffer()) } }
}

export function orderSamples() {
  return Promise.all(layouts.map(receipt))
}
