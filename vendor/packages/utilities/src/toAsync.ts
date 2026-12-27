/// <reference lib="es2015.promise" />
// SPDX-License-Identifier: MIT
/* module
 * since: 1.8.0
 * callMode: legacy
 */
import isGeneratorFn = require('./isGeneratorFn')
import isPromise = require('./isPromise')
import toArr = require('./toArr')
import toStr = require('./toStr')
import type types = require('./types')

interface Step { done: boolean; value: any }
interface GeneratorSteps {
  next(value: unknown): Step
  throw(reason: unknown): Step
}

function toAsync(fn: types.AnyFn): types.AnyFn {
  if (!isGeneratorFn(fn)) throw new TypeError('Expected a generator function')
  return function (this: unknown) {
    const args = toArr(arguments)
    return new Promise((resolve, reject) => {
      const generator: GeneratorSteps = fn.apply(this, args)
      const fulfilled = (value?: unknown) => advance('next', value)
      const rejected = (reason: unknown) => advance('throw', reason)

      function advance(method: 'next' | 'throw', input: unknown): void {
        let step: Step
        try {
          step = generator[method](input)
        } catch (reason) {
          return reject(reason)
        }
        if (step.done) {
          resolve(step.value)
          return
        }
        if (isPromise(step.value)) {
          // A yielded thenable observes callback return values; do not pass
          // through the return of the next .then() call.
          step.value.then(fulfilled, rejected)
          return
        }
        rejected(new TypeError(`You may only yield a promise, ${toStr(step.value)} is passed`))
      }

      fulfilled()
    })
  }
}

export = toAsync
