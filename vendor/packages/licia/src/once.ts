// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
type Callback = (...args: any[]) => any

function once(fn: Callback): Callback
function once(): Callback {
  let initialize: Callback | undefined = arguments[0]
  let started = false
  let result: any
  return function (this: unknown) {
    if (!started) {
      started = true
      const callback = initialize as Callback
      initialize = undefined
      result = callback.apply(this, arguments as any)
    }
    return result
  }
}

export = once
