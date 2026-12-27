// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.20.0
 */
import Class = require('./Class')
import Queue = require('./Queue')

interface Semaphore {
  wait(fn: () => void): void
  signal(): void
}

interface Permits extends Semaphore {
  _counter: number
  _tasks: Queue
}

const Semaphore = Class({
  className: 'Semaphore',
  initialize(this: Permits, counter = 1) {
    this._counter = counter
    this._tasks = new Queue()
  },
  wait(this: Permits, fn: () => unknown) {
    if (!(this._counter > 0)) {
      this._tasks.enqueue(fn)
      return
    }
    this._counter--
    return fn()
  },
  signal(this: Permits) {
    const waiter: (() => unknown) | undefined = this._tasks.dequeue()
    // A queued waiter receives the permit directly, including on re-entry.
    if (waiter) return waiter()
    this._counter++
  },
}) as unknown as { new(counter?: number): Semaphore }

export = Semaphore
