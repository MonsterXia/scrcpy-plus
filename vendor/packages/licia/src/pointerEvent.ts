// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import root = require('./root')

type Gesture = 'down' | 'move' | 'up'
const names = 'PointerEvent' in root ? { down: 'pointerdown', move: 'pointermove', up: 'pointerup' }
  : 'ontouchstart' in root ? { down: 'touchstart', move: 'touchmove', up: 'touchend' }
  : { down: 'mousedown', move: 'mousemove', up: 'mouseup' }

function pointerEvent(type: Gesture): string {
  return names[type]
}

export = pointerEvent
