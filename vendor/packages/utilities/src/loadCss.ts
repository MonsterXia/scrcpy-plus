// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import noop = require('./noop')
import type types = require('./types')

function loadCss(src: string, cb?: types.AnyFn): void {
  const onLoad = cb || noop
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.type = 'text/css'
  link.onerror = () => { onLoad(false) }
  link.onload = () => { onLoad(true) }
  link.href = src
  document.head.appendChild(link)
}

export = loadCss
