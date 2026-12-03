// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
import type types = require('./types')

function after<T extends types.AnyFn>(n: number, fn: T): T {
  return function (this: unknown) {
    n--
    if (n < 1) return fn.apply(this, arguments as unknown as any[])
  } as T
}

export = after
