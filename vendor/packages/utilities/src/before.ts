// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
import type types = require('./types')

function before<T extends types.AnyFn>(n: number, fn: T): T {
  let remaining: T | null = fn
  let previous: any
  return function (this: unknown) {
    if (--n > 0) previous = remaining!.apply(this, arguments as unknown as any[])
    if (n <= 1) remaining = null
    return previous
  } as T
}

export = before
