// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import types = require('./types')

const doc = document
const legacyScroll = (doc.documentElement as HTMLElement & { doScroll?: unknown }).doScroll
let loaded = /^(loaded|c)/.test(doc.readyState) || (!legacyScroll && /^i/.test(doc.readyState))
const pending: types.AnyFn[] = []

function flush(): void {
  doc.removeEventListener('DOMContentLoaded', flush)
  loaded = true
  let callback: types.AnyFn | undefined
  while ((callback = pending.shift())) callback()
}

if (!loaded) doc.addEventListener('DOMContentLoaded', flush)

function ready(fn: types.AnyFn): void {
  if (loaded) setTimeout(fn, 0)
  else pending.push(fn)
}

export = ready
