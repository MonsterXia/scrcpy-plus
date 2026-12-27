// SPDX-License-Identifier: MIT
import type types = require('./types')

type Tick = (cb: types.AnyFn) => void
declare const UTILITY_TEST_FALLBACK: boolean
declare const process: { nextTick: Tick }
declare const setImmediate: Tick

function checked(callback: types.AnyFn): types.AnyFn {
    if (typeof callback === 'function') return callback
    throw new TypeError((callback as unknown as string) + ' is not a function')
}

function selectQueue(): Tick {
    if (typeof process === 'object' && process.nextTick && !UTILITY_TEST_FALLBACK) return process.nextTick
    // Look up the selected scheduler at call time, just like the host path.
    if (typeof setImmediate === 'function') return cb => { setImmediate(checked(cb)) }
    return cb => { setTimeout(checked(cb), 0) }
}

const nextTick: Tick = selectQueue()
export = nextTick
