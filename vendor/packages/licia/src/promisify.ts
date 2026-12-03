// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
import restArgs = require('./restArgs')
import root = require('./root')
import type types = require('./types')

function promisify<TArgs extends any[], TResult>(
  fn: (...args: [...TArgs, (err: any, result: TResult) => void]) => any,
  multiArgs?: false,
): (...args: TArgs) => Promise<TResult>
function promisify(fn: types.AnyFn, multiArgs?: boolean): (...args: any[]) => Promise<any>
function promisify(fn: types.AnyFn, multiArgs?: boolean): (...args: any[]) => Promise<any> {
  return restArgs(function (args: any[]) {
    // Resolve the host constructor on every call. The executor's receiver,
    // not the calling wrapper's receiver, is forwarded to the original fn.
    return new root.Promise(function (this: unknown, resolve: (value: any) => void, reject: (reason: any) => void) {
      const complete = restArgs(function (error: unknown, results: any[]) {
        if (error) return reject(error)
        if (!multiArgs) return resolve(results[0])
        resolve(results)
      })
      args.push(complete)
      fn.apply(this, args)
    })
  })
}

export = promisify
