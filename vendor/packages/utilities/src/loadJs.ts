// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import type types = require('./types')

function loadJs(src: string, cb?: types.AnyFn): void {
  const script = document.createElement('script') as HTMLScriptElement & { readyState?: string }
  script.src = src
  script.onload = () => {
    const pending = script.readyState && script.readyState != 'complete' && script.readyState != 'loaded'
    if (cb) cb(!pending)
  }
  // Unlike onload, the legacy error handler requires a callback.
  script.onerror = () => { cb!(false) }
  document.body.appendChild(script)
}

export = loadJs
