// SPDX-License-Identifier: MIT
import nextTick = require('./nextTick')
import noop = require('./noop')
import restArgs = require('./restArgs')
import type types = require('./types')

function waterfall(tasks: types.AnyFn[], cb?: types.AnyFn): void {
  const complete = cb || noop
  let index = 0
  const advance = restArgs(function (error: unknown, values: any[]) {
    if (++index >= tasks.length || error) {
      values.unshift(error)
      nextTick(() => { complete.apply(null, values) })
    } else {
      values.push(advance)
      tasks[index].apply(null, values)
    }
  })

  if (tasks.length) tasks[0](advance)
  else nextTick(() => { complete() })
}

export = waterfall
