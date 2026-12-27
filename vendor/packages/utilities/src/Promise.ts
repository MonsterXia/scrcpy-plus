// SPDX-License-Identifier: MIT
/// <reference lib="es2015.promise" />
/* module
 * env: all
 * test: manual
 * callMode: legacy
 */
import Class = require('./Class')
import isFn = require('./isFn')
import isObj = require('./isObj')
import nextTick = require('./nextTick')
import noop = require('./noop')
import toArr = require('./toArr')

type Settle = (value: any) => void
type Executor = (resolve: Settle, reject: Settle) => void
type Callback = (value: any) => any
type Settled = { kind: 'fulfilled' | 'rejected'; value: any }
type Outcome = { kind: 'pending'; listeners: Listener[] }
  | { kind: 'adopted'; promise: CompatPromise }
  | Settled
type Listener = (state: Settled) => void

interface CompatPromise {
  outcome: Outcome
  then(onFulfilled?: unknown, onRejected?: unknown): CompatPromise
}

function run(executor: Executor, resolve: Settle, reject: Settle) {
  let open = true
  const once = (settle: Settle): Settle => value => {
    if (!open) return
    open = false
    settle(value)
  }
  const rejectOnce = once(reject)
  try {
    executor(once(resolve), rejectOnce)
  } catch (error) {
    rejectOnce(error)
  }
}

function subscribe(promise: CompatPromise, listener: Listener) {
  let state = promise.outcome
  while (state.kind === 'adopted') state = state.promise.outcome
  if (state.kind === 'pending') {
    state.listeners.push(listener)
  } else {
    const settled = state
    nextTick(() => listener(settled))
  }
}

function publish(promise: CompatPromise, outcome: Exclude<Outcome, { kind: 'pending' }>) {
  const previous = promise.outcome
  if (previous.kind !== 'pending') return
  promise.outcome = outcome
  for (const listener of previous.listeners) subscribe(promise, listener)
}

function rejectPromise(promise: CompatPromise, value: any) {
  publish(promise, { kind: 'rejected', value })
}

function resolvePromise(promise: CompatPromise, value: any) {
  try {
    if (value === promise) throw new TypeError('A promise cannot be resolved with itself')
    if (value && (isObj(value) || isFn(value))) {
      const then = value.then
      if (value instanceof RuntimePromise) {
        let adopted = value
        while (adopted.outcome.kind === 'adopted') {
          adopted = adopted.outcome.promise
          // Mutual adoption leaves both promises pending, as on the native path.
          if (adopted === promise) return
        }
        publish(promise, { kind: 'adopted', promise: value })
        return
      }
      if (isFn(then)) {
        run((resolve, reject) => then.apply(value, [resolve, reject]),
          next => resolvePromise(promise, next), reason => rejectPromise(promise, reason))
        return
      }
    }
    publish(promise, { kind: 'fulfilled', value })
  } catch (error) {
    rejectPromise(promise, error)
  }
}

const RuntimePromise = Class({
  className: 'Promise',
  initialize(this: CompatPromise, executor: Executor) {
    if (!isObj(this)) throw new TypeError('Promises must be constructed via new')
    if (!isFn(executor)) throw new TypeError(executor + ' is not a function')
    this.outcome = { kind: 'pending', listeners: [] }
    run(executor, value => resolvePromise(this, value), reason => rejectPromise(this, reason))
  },
  then(this: CompatPromise, onFulfilled?: Callback, onRejected?: Callback) {
    const child = new RuntimePromise(noop)
    const fulfilled = isFn(onFulfilled) ? onFulfilled : undefined
    const rejected = isFn(onRejected) ? onRejected : undefined
    subscribe(this, ({ kind, value }) => {
      const success = kind === 'fulfilled'
      const callback = success ? fulfilled : rejected
      if (!callback) {
        if (success) resolvePromise(child, value)
        else rejectPromise(child, value)
        return
      }
      try {
        resolvePromise(child, callback(value))
      } catch (error) {
        rejectPromise(child, error)
      }
    })
    return child
  },
  catch(this: CompatPromise, onRejected: Callback) {
    return this.then(null, onRejected)
  },
}, {
  resolve(value: any) {
    if (value && isObj(value) && value.constructor === RuntimePromise) return value
    return new RuntimePromise(resolve => resolve(value))
  },
  reject(reason: any) {
    return new RuntimePromise((_, reject) => reject(reason))
  },
  all(values: any) {
    const items = toArr(values)
    return new RuntimePromise((resolve, reject) => {
      let unresolved = items.length
      if (!unresolved) {
        resolve([])
        return
      }
      function store(index: number, value: any) {
        try {
          if (value && (isObj(value) || isFn(value))) {
            const then = value.then
            if (isFn(then)) {
              run((resolve, fail) => then.call(value, resolve, fail), next => store(index, next), reject)
              return
            }
          }
          // A read-only slot retains its value through the legacy script assignment.
          items[index] = value
          if (--unresolved === 0) resolve(items)
        } catch (error) {
          reject(error)
        }
      }
      for (let index = 0; index < items.length; index++) store(index, items[index])
    })
  },
  race(values: ArrayLike<{ then: (resolve: Settle, reject: Settle) => void }>) {
    return new RuntimePromise((resolve, reject) => {
      for (let index = 0, count = values.length; index < count; index++) values[index].then(resolve, reject)
    })
  },
}) as unknown as { new(executor: Executor): CompatPromise }

// The published declaration presents the ambient Promise type on this path.
type CompatiblePromise<T> = Promise<T>
const CompatiblePromise: typeof Promise = RuntimePromise as unknown as typeof Promise
export = CompatiblePromise
