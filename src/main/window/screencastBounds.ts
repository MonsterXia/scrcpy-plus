// SPDX-License-Identifier: MIT
import { screen, type Rectangle } from 'electron'
import type { MirrorWindow } from 'share/main/lib/window'

export function fitNativeMirror(win: MirrorWindow, width: number, height: number, verticalInset: number, horizontalInset: number) {
  if (![width, height].every(value => Number.isInteger(value) && value > 0 && value <= 16384) ||
    ![verticalInset, horizontalInset].every(value => Number.isFinite(value) && value >= 0 && value <= 512)) throw new Error('Invalid mirror dimensions')
  win.mirrorRatio = width / height
  if (win.mirrorHost || win.isMaximized() || win.isFullScreen()) return
  const bounds = win.getBounds(), content = win.getContentBounds()
  const area = screen.getDisplayMatching(bounds).workArea
  const insetX = bounds.width - content.width + horizontalInset
  const insetY = bounds.height - content.height + verticalInset
  const ratio = width / height
  if (win.useMirrorPlacement?.(ratio)) {
    // Electron can resize the window immediately when applying the drag
    // constraint. Replace the startup minima with the fitted minima first.
    win.setMinimumSize(Math.min(280, bounds.width), Math.min(320, bounds.height, bounds.width))
    win.setAspectRatio(ratio, { width: insetX, height: insetY })
    win.setBounds(bounds)
    return
  }
  const videoArea = Math.max(1, content.width - horizontalInset) * Math.max(1, content.height - verticalInset)
  const videoWidth = Math.min(Math.sqrt(videoArea * ratio), Math.max(1, area.width - insetX), Math.max(1, area.height - insetY) * ratio)
  const fittedWidth = Math.min(area.width, Math.max(1, Math.round(videoWidth + insetX)))
  const fittedHeight = Math.min(area.height, Math.max(1, Math.round(videoWidth / ratio + insetY)))
  win.setMinimumSize(Math.min(280, fittedWidth), Math.min(320, fittedHeight))
  win.setAspectRatio(ratio, { width: insetX, height: insetY })
  win.setBounds({ x: Math.round(Math.max(area.x, Math.min(bounds.x, area.x + area.width - fittedWidth))),
    y: Math.round(Math.max(area.y, Math.min(bounds.y, area.y + area.height - fittedHeight))), width: fittedWidth, height: fittedHeight })
}

function place(win: MirrorWindow, area: Rectangle, bounds: Rectangle) {
  // All coordinates are DIPs, including the origin of a secondary display.
  const x = Math.min(Math.max(area.x, bounds.x), area.x + area.width - bounds.width)
  const y = Math.min(Math.max(area.y, bounds.y), area.y + area.height - bounds.height)
  win.setBounds({ ...bounds, x: Math.round(x), y: Math.round(y) })
}

export function restoreScreencastBounds(win: MirrorWindow) {
  const bounds = win.getBounds()
  const { workArea } = screen.getDisplayMatching(bounds)
  win.setMinimumSize(Math.min(workArea.width, bounds.width, 320), Math.min(workArea.height, bounds.height, 320))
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
  if (win.useMirrorPlacement?.(aspect)) return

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
