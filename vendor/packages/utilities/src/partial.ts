// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
import restArgs = require('./restArgs')
import toArr = require('./toArr')
import type types = require('./types')

const partial: (fn: types.AnyFn, ...partials: any[]) => types.AnyFn = restArgs(
  (fn: types.AnyFn, leading: any[]) => function (this: unknown) {
    const prefix: any[] = []
    const args = prefix.concat(leading).concat(toArr(arguments))
    return fn.apply(this, args)
  },
)

export = partial
