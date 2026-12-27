// SPDX-License-Identifier: MIT
import toArr = require('./toArr')
import type types = require('./types')

function curry(fn: types.AnyFn): types.AnyFn {
  const arity = fn.length
  function curriedFn() {
    const collected = toArr(arguments)
    if (collected.length < arity) {
      return function () {
        return (curriedFn as types.AnyFn).apply(null, collected.concat(toArr(arguments)))
      }
    }
    return fn.apply(null, collected)
  }
  return curriedFn
}

export = curry
