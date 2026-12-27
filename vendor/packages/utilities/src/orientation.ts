// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import Emitter = require('./Emitter')
import safeGet = require('./safeGet')

declare namespace orientation {
  interface IOrientation extends Emitter {
    get(): string
  }
}

const screen = window.screen
const orientation = {
  get() {
    const type: string | undefined = screen && safeGet(screen, 'orientation.type')
    if (type) return type.split('-').shift()!
    return window.innerWidth > window.innerHeight ? 'landscape' : 'portrait'
  },
} as orientation.IOrientation
Emitter.mixin(orientation)
window.addEventListener('orientationchange', () => {
  setTimeout(() => { orientation.emit('change', orientation.get()) }, 200)
}, false)

export = orientation
