/// <reference lib="es2015.promise" />
// SPDX-License-Identifier: MIT
/* module
 * since: 1.4.3
 */
import now = require('./now')

type Condition<T> = () => T | PromiseLike<T>

function waitUntil<T>(condition: Condition<T>, timeout?: number, interval?: number): Promise<T>
function waitUntil<T>(condition: Condition<T>, ...timing: (number | undefined)[]): Promise<T> {
  const timeout = timing.length < 1 || timing[0] === undefined ? 0 : timing[0]
  const interval = timing.length < 2 || timing[1] === undefined ? 250 : timing[1]

  function evaluate(): Promise<T> {
    return new Promise((resolve, reject) => {
      try {
        resolve(condition())
      } catch (reason) {
        reject(reason)
      }
    })
  }

  return new Promise((resolve, reject) => {
    const started = now()
    const poll = () => {
      evaluate().then(value => {
        const elapsed = now() - started
        // A completed truthy condition wins even if its evaluation took
        // longer than the timeout. Only a falsy result reaches the deadline.
        if (value) resolve(value)
        else if (timeout && elapsed >= timeout) reject(Error(`Wait timed out after ${timeout} ms`))
        else setTimeout(poll, interval)
      }, reject)
    }
    poll()
  })
}

export = waitUntil
