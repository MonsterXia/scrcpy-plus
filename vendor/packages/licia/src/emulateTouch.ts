// SPDX-License-Identifier: MIT
/* module
 * env: browser
 * since: 1.9.0
 * callMode: legacy
 */
import trigger = require('./trigger')
import root = require('./root')

const hasTouchSupport = 'ontouchstart' in root

type Target = (Element | Document) & { _isEmulated?: boolean }
function emulateTouch(el: Element): void
function emulateTouch(...[el = document]: [Target?]): void {
  if (hasTouchSupport || el._isEmulated) return
  el._isEmulated = true
  el.addEventListener('mousedown', onMouse('touchstart'), true)
  el.addEventListener('mousemove', onMouse('touchmove'), true)
  el.addEventListener('mouseup', onMouse('touchend'), true)
}

function onMouse(type: string) {
  return (event: Event) => {
    const mouse = event as MouseEvent
    if (mouse.which !== 1) return
    trigger(mouse.target as Element, type, {
      altKey: mouse.altKey,
      ctrlKey: mouse.ctrlKey,
      metaKey: mouse.metaKey,
      shiftKey: mouse.shiftKey,
      touches: activeTouches(mouse),
      targetTouches: activeTouches(mouse),
      changedTouches: touchList(mouse),
    })
  }
}

function activeTouches(mouse: MouseEvent) {
  return touchList(mouse.type == 'mouseup' ? undefined : mouse)
}

class Touch {
  identifier: number
  target: EventTarget | null
  clientX: number
  clientY: number
  screenX: number
  screenY: number
  pageX: number
  pageY: number

  constructor(target: EventTarget | null, identifier: number, position: MouseEvent, dx?: number, dy?: number) {
    const x = dx || 0
    const y = dy || 0
    this.identifier = identifier
    this.target = target
    this.clientX = position.clientX + x
    this.clientY = position.clientY + y
    this.screenX = position.screenX + x
    this.screenY = position.screenY + y
    this.pageX = position.pageX + x
    this.pageY = position.pageY + y
  }
}

function touchList(mouse?: MouseEvent) {
  const list = [] as unknown as Touch[] & { item(index: number): Touch | null }
  list.item = function (index) { return this[index] || null }
  if (mouse) list.push(new Touch(mouse.target, 1, mouse, 0, 0))
  return list
}

export = emulateTouch
