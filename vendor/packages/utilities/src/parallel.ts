// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
import each = require('./each')
import nextTick = require('./nextTick')
import noop = require('./noop')
import type types = require('./types')

function parallel(tasks: types.AnyFn[], cb?: types.AnyFn): void {
  let complete = cb || noop
  let pending = tasks.length
  const results: any[] = []

  function deliver(error: unknown): void {
    nextTick(() => {
      complete(error, results)
      complete = noop
    })
  }

  if (!pending) return deliver(null)
  each(tasks, (task, index) => {
    task((error: unknown, value: unknown) => {
      results[index] = value
      // Keep the same live results array even when later tasks finish after
      // the error has been delivered.
      if (--pending === 0 || error) deliver(error)
    })
  })
}

export = parallel
