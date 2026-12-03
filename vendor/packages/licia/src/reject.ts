// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
import filter = require('./filter')
import safeCb = require('./safeCb')
import type types = require('./types')

function reject<T>(list: types.List<T>, iterator: types.ListIterator<T, boolean>, context?: any): T[]
function reject<T>(object: types.Dictionary<T>, iterator: types.ObjectIterator<T, boolean>, context?: any): T[]
function reject(source: any, predicate: types.AnyFn, context?: any): any[] {
  // Bind the wrapper, not the predicate: the wrapper uses legacy receiver
  // coercion, including when forwarding to a strict caller-supplied function.
  const include = safeCb(function (this: unknown) {
    return !predicate.apply(this, arguments as unknown as any[])
  }, context)
  return filter(source, include)
}

export = reject
