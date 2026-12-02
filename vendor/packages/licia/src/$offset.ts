// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import $safeEls = require('./$safeEls')

namespace $offset {
  export interface IOffset {
    left: number
    top: number
    width: number
    height: number
  }
}

function $offset(element: $safeEls.El): $offset.IOffset {
  const bounds = $safeEls(element)[0].getBoundingClientRect()
  return {
    left: window.pageXOffset + bounds.left,
    top: window.pageYOffset + bounds.top,
    width: Math.round(bounds.width),
    height: Math.round(bounds.height),
  }
}

export = $offset
