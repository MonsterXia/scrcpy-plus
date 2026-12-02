// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import isStr = require('./isStr')
import toArr = require('./toArr')

const root = document

namespace $safeEls {
  export type El = Element | Element[] | NodeListOf<Element> | string
}

function $safeEls(val: $safeEls.El): Element[] {
  if (val && isStr(val)) return toArr(root.querySelectorAll(val))
  return toArr(val as ArrayLike<Element>)
}

export = $safeEls
