// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
import keys = require('./keys')
import safeCb = require('./safeCb')
import type types = require('./types')

function mapObj<T, TResult>(object: types.Dictionary<T>, iterator: types.ObjectIterator<T, TResult>, context?: any): types.Dictionary<TResult> {
  const transform = safeCb(iterator, context)
  const names = keys(object)
  const result: types.Dictionary<TResult> = {}
  for (const name of names) result[name] = transform(object[name], name, object)
  return result
}

export = mapObj
