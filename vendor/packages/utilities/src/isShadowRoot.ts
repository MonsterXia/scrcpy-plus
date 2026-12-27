// SPDX-License-Identifier: MIT
/* module
 * env: browser
 * since: 1.43.0
 */
function isShadowRoot(val: any): val is ShadowRoot {
  return window.ShadowRoot ? val instanceof ShadowRoot : false
}

export = isShadowRoot
