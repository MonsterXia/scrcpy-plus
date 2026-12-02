// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import isStr = require('./isStr')

// The legacy toArr module accepts array-like Select instances and preserves
// array identity. Its runtime and generated module live beside this output.
declare function require(name: './toArr'): (input: unknown) => Element[]
const toArr = require('./toArr')
const root = document

namespace $safeEls {
  export type El = Element | Element[] | NodeListOf<Element> | string
}

function $safeEls(val: $safeEls.El): Element[] {
  return toArr(val && isStr(val) ? root.querySelectorAll(val) : val)
}

export = $safeEls
