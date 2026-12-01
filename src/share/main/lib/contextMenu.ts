// SPDX-License-Identifier: MIT
import { BrowserWindow, Menu } from 'electron'
import type { IpcMainInvokeEvent, MenuItemConstructorOptions, WebContents } from 'electron'
import { mirrorOwner } from './window'

// The renderer keeps the commands. IPC carries only their IDs and native menu options.
type RendererMenuItem = Omit<MenuItemConstructorOptions, 'click' | 'submenu'> & {
  click?: string
  submenu?: RendererMenuItem[]
}

function nativeItems(sender: WebContents, items: RendererMenuItem[]): MenuItemConstructorOptions[] {
  return items.map(({ click, submenu, ...options }) => {
    const item: MenuItemConstructorOptions = options
    if (submenu) item.submenu = nativeItems(sender, submenu)
    if (typeof click === 'string') {
      item.click = () => {
        if (!sender.isDestroyed()) sender.send('clickContextMenu', click)
      }
    }
    return item
  })
}

export function showContextMenu({ sender }: IpcMainInvokeEvent, x: number, y: number, items: RendererMenuItem[]) {
  const mirror = mirrorOwner(sender)
  const host = mirror?.mirrorHost ?? mirror ?? BrowserWindow.fromWebContents(sender)
  if (!host || host.isDestroyed()) return

  const bounds = mirror?.mirrorView?.getBounds()
  host.focus()
  const menu = Menu.buildFromTemplate(nativeItems(sender, items))
  menu.popup({ window: host, x: Math.round(x + (bounds?.x ?? 0)), y: Math.round(y + (bounds?.y ?? 0)) })
}
