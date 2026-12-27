// SPDX-License-Identifier: MIT
/* module
 * env: browser
 * since: 1.46.0
 */
import Emitter = require('./Emitter')
import MediaQuery = require('./MediaQuery')

declare namespace dpr {
  interface IDpr extends Emitter {
    get(): number
  }
}

function get(): number {
  return window.devicePixelRatio || 1
}

const query = new MediaQuery(`(resolution: ${get()}dppx)`)
const dpr = { get } as dpr.IDpr
Emitter.mixin(dpr)
query.on('unmatch', () => {
  const ratio = get()
  // Rebind first so the emitter is already watching the new resolution.
  query.setQuery(`(resolution: ${ratio}dppx)`)
  dpr.emit('change', ratio)
})

export = dpr
