// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
import restArgs = require('./restArgs')
import type types = require('./types')

function callbackify(fn: types.AnyFn): types.AnyFn {
  return restArgs(function (this: unknown, args: any[]) {
    const complete = args.pop() as types.AnyFn
    // Subscribe directly: synchronous throws and synchronous thenables are
    // observable, and the callback wrapper itself returns no result.
    const thenable = fn.apply(this, args)
    thenable.then(
      (value: unknown) => { complete(null, value) },
      (reason: unknown) => { complete(reason === null ? new Error() : reason) },
    )
  })
}

export = callbackify
