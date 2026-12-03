// SPDX-License-Identifier: MIT
import noop = require('./noop')
import type types = require('./types')

function tryIt(fn: types.AnyFn, cb?: types.AnyFn): void {
  const notify = cb || noop
  // Including the success callback in the try is observable if it throws.
  try {
    notify(null, fn())
  } catch (reason) {
    notify(reason)
  }
}

export = tryIt
