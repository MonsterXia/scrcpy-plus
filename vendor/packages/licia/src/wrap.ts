// SPDX-License-Identifier: MIT
import partial = require('./partial')
import type types = require('./types')

function wrap(fn: types.AnyFn, wrapper: types.AnyFn): types.AnyFn {
  return partial(wrapper, fn)
}

export = wrap
