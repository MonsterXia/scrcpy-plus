// SPDX-License-Identifier: MIT
/* module
 * since: 1.7.0
 * callMode: legacy
 */
import callbackify = require('./callbackify')
import isFn = require('./isFn')
import last = require('./last')
import promisify = require('./promisify')
import type types = require('./types')

function universalify(fn: types.AnyFn, type: string): types.AnyFn {
  const fromCallback = type === 'callback'
  const withCallback = fromCallback ? fn : callbackify(fn)
  const withPromise = fromCallback ? promisify(fn) : fn
  return function (this: unknown, ...args: any[]) {
    if (isFn(last(args))) withCallback.apply(this, args)
    else return withPromise.apply(this, args)
  }
}

export = universalify
