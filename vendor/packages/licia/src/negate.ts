// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
import type types = require('./types')

function negate<T extends types.AnyFn>(predicate: T): T {
  return function (this: unknown) {
    return !predicate.apply(this, arguments as unknown as any[])
  } as T
}

export = negate
