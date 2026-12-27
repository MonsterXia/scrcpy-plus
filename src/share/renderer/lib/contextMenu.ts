// SPDX-License-Identifier: MIT
import UiMenu, { type IMenuItemOptions } from '@scrcpy-plus/ui-menu'

let callbacks = new Map<string, () => void>()

UiMenu.present = (items, x, y) => {
  const current = new Map<string, () => void>()
  function serialize(template: IMenuItemOptions[]): any[] {
    return template.map(item => {
      const copy: Record<string, unknown> = { ...item }
      if (typeof item.click === 'function') {
        const key = crypto.randomUUID()
        current.set(key, item.click)
        copy.click = key
      }
      if (Array.isArray(item.submenu)) copy.submenu = serialize(item.submenu)
      return copy
    })
  }
  const template = serialize(items)
  callbacks = current
  void main.showContextMenu(x, y, template)
}

main.on('clickContextMenu', (key: string) => {
  const action = callbacks.get(key)
  if (action) {
    callbacks.clear()
    action()
  }
})

export default function contextMenu(event: { clientX: number; clientY: number }, template: IMenuItemOptions[], current = () => true) {
  const { clientX, clientY } = event
  const menu = UiMenu.build(template)
  setTimeout(() => { if (current()) menu.show(clientX, clientY) }, 150)
}
