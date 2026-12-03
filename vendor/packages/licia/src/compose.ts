// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
import type types = require('./types')

function compose(...fn: types.AnyFn[]): types.AnyFn {
  return function (this: unknown) {
    const rightmost = fn.length - 1
    let value = fn[rightmost].apply(this, arguments as unknown as any[])
    for (let index = rightmost - 1; index >= 0; index--) {
      value = fn[index].call(this, value)
    }
    return value
  }
}

export = compose
