// SPDX-License-Identifier: MIT
import { loadImage } from '../../screencast/lib/util'

export async function toPng(source: string): Promise<string> {
  const screenshot = await loadImage(source).catch(() => {
    throw new Error('Image decode failed')
  })

  const surface = document.createElement('canvas')
  surface.width = screenshot.width
  surface.height = screenshot.height
  const painter = surface.getContext('2d')
  if (!painter) throw new Error('No ctx')

  painter.drawImage(screenshot, 0, 0)
  return surface.toDataURL('image/png')
}
