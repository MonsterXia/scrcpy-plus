// SPDX-License-Identifier: MIT
/* module
 * env: browser
 * since: 1.4.0
 * callMode: legacy
 */
import Emitter = require('./Emitter')
import toBool = require('./toBool')

declare namespace fullscreen {
  interface IFullscreen extends Emitter {
    request(el?: Element): void
    exit(): void
    toggle(el?: Element): void
    isActive(): boolean
    getEl(): Element | null
    isEnabled(): boolean
  }
}

// Each family uses its own method, state and event names.
const mappings = [
  ['requestFullscreen', 'exitFullscreen', 'fullscreenElement', 'fullscreenEnabled', 'fullscreenchange', 'fullscreenerror'],
  ['webkitRequestFullscreen', 'webkitExitFullscreen', 'webkitFullscreenElement', 'webkitFullscreenEnabled', 'webkitfullscreenchange', 'webkitfullscreenerror'],
  ['mozRequestFullScreen', 'mozCancelFullScreen', 'mozFullScreenElement', 'mozFullScreenEnabled', 'mozfullscreenchange', 'mozfullscreenerror'],
  ['msRequestFullscreen', 'msExitFullscreen', 'msFullscreenElement', 'msFullscreenEnabled', 'MSFullscreenChange', 'MSFullscreenError'],
] as const

type Api = typeof mappings[number]
type FullscreenOperation = () => Promise<void> | void
type FullscreenDocument = Document & Record<Api[1], FullscreenOperation> & Record<Api[2], Element | null> & Record<Api[3], unknown>

// Keep the last vendor mapping when none of the exit members exists.
let api: Api = mappings[3]
for (const mapping of mappings) {
  if (mapping[1] in document) {
    api = mapping
    break
  }
}

const fullscreen: fullscreen.IFullscreen = {
  request(...[el = document.documentElement]: [Element?]) {
    const target = el as Element & Record<Api[0], FullscreenOperation>
    const pending = target[api[0]]()
    // Browser events remain the notification channel for fullscreen errors.
    if (pending?.catch) void pending.catch(() => {})
  },
  exit() {
    const host = document as FullscreenDocument
    const pending = host[api[1]]()
    if (pending?.catch) void pending.catch(() => {})
  },
  toggle(...[el = document.documentElement]: [Element?]) {
    if (this.isActive()) this.exit()
    else this.request(el)
  },
  isActive() { return toBool(this.getEl()) },
  isEnabled() { return toBool((document as FullscreenDocument)[api[3]]) },
  getEl() { return (document as FullscreenDocument)[api[2]] },
} as fullscreen.IFullscreen

Emitter.mixin(fullscreen)
document.addEventListener(api[4], () => { fullscreen.emit('change') })
document.addEventListener(api[5], () => { fullscreen.emit('error') })

export = fullscreen
