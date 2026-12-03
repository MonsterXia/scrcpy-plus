// SPDX-License-Identifier: MIT
/* module
 * since: 1.34.0
 * callMode: legacy
 */
import defaults = require('./defaults')
import isArr = require('./isArr')
import isErr = require('./isErr')
import noop = require('./noop')
import toArr = require('./toArr')
import type types = require('./types')

interface Hooks {
  before?: types.AnyFn
  after?: types.AnyFn
  error?: types.AnyFn
}

const defaultsForHooks = { before: noop, after: noop, error: noop }

function hookFn<T>(fn: T, options: Hooks): T {
  defaults(options, defaultsForHooks)
  const hooks = options as Required<Hooks>
  const target = fn as types.AnyFn
  return function (this: unknown) {
    const original = toArr(arguments)
    // A failure in before bypasses the error hook.
    const replacement = hooks.before.apply(this, original)
    const args = isArr(replacement) ? replacement : original
    try {
      const value = target.apply(this, args)
      const changed = hooks.after.call(this, value)
      return changed || value
    } catch (reason) {
      const changed = hooks.error(reason)
      if (!changed) throw reason
      if (isErr(changed)) throw changed
      return changed
    }
  } as T
}

export = hookFn
