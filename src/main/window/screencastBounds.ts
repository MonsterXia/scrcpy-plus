// SPDX-License-Identifier: MIT
import { screen, type Rectangle } from 'electron'
import type { MirrorWindow } from 'share/main/lib/window'

function place(win: MirrorWindow, area: Rectangle, bounds: Rectangle) {
  // All coordinates are DIPs, including the origin of a secondary display.
  const x = Math.min(Math.max(area.x, bounds.x), area.x + area.width - bounds.width)
  const y = Math.min(Math.max(area.y, bounds.y), area.y + area.height - bounds.height)
  win.setBounds({ ...bounds, x: Math.round(x), y: Math.round(y) })
}

export function restoreScreencastBounds(win: MirrorWindow) {
  const bounds = win.getBounds()
  const { workArea } = screen.getDisplayMatching(bounds)
  win.setMinimumSize(Math.min(workArea.width, 320), Math.min(workArea.height, 320))
  place(win, workArea, {
    ...bounds,
    width: Math.min(workArea.width, bounds.width),
    height: Math.min(workArea.height, bounds.height),
  })
}

export function fitScreencast(win: MirrorWindow, frameWidth: number, frameHeight: number, inset: number) {
  const validSide = (side: number) => Number.isInteger(side) && side >= 1 && side <= 16384
  if (!validSide(frameWidth) || !validSide(frameHeight) || !Number.isFinite(inset) || inset < 0 || inset > 512) {
    throw new Error('Invalid screencast dimensions')
  }
  const aspect = frameWidth / frameHeight
  win.mirrorRatio = aspect
  if (win.mirrorHost || win.isFullScreen() || win.isMaximized()) return

  const current = win.getBounds()
  const content = win.getContentBounds()
  const { workArea } = screen.getDisplayMatching(current)
  const horizontalChrome = Math.max(0, current.width - content.width)
  const verticalChrome = Math.max(0, current.height - content.height) + inset
  const availableWidth = Math.max(1, workArea.width - horizontalChrome)
  const availableHeight = Math.max(1, workArea.height - verticalChrome)
  const videoArea = content.width * Math.max(1, content.height - inset)
  const videoWidth = Math.min(Math.sqrt(videoArea * aspect), availableWidth, availableHeight * aspect)
  const width = Math.min(workArea.width, Math.max(1, Math.round(videoWidth + horizontalChrome)))
  const height = Math.min(workArea.height, Math.max(1, Math.round(videoWidth / aspect + verticalChrome)))
  win.setMinimumSize(Math.min(320, width), Math.min(320, height))
  // A one-DIP fit after unmerging must not round a half-DIP offset into a
  // window move. Keep that axis anchored and let place() clamp at display edges.
  const offset = (delta: number) => Math.abs(delta) <= 1 ? 0 : delta / 2
  place(win, workArea, {
    width, height,
    x: current.x + offset(current.width - width),
    y: current.y + offset(current.height - height),
  })
}
