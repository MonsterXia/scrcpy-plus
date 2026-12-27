// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
import Class = require('./Class')
import clone = require('./clone')
import each = require('./each')
import toArr = require('./toArr')
import type types = require('./types')

declare class SingleEmitter {
    addListener(listener: types.AnyFn): void
    rmListener(listener: types.AnyFn): void
    emit(...args: any[]): void
    rmAllListeners(): void
    static mixin(obj: any): void
}

interface ListenerHost extends SingleEmitter {
    _listeners: types.AnyFn[]
}
const keys: (keyof SingleEmitter)[] = ['addListener', 'rmListener', 'emit', 'rmAllListeners']
const Emitter = Class({
    initialize: function SingleEmitter(this: ListenerHost) {
        this._listeners = []
    },
    addListener(this: ListenerHost, listener: types.AnyFn) {
        this._listeners.push(listener)
    },
    rmListener(this: ListenerHost, listener: types.AnyFn) {
        const index = this._listeners.indexOf(listener)
        if (index > -1) this._listeners.splice(index, 1)
    },
    rmAllListeners(this: ListenerHost) {
        this._listeners = []
    },
    emit(this: ListenerHost) {
        const args = toArr(arguments)
        // Changes during a callback do not affect this dispatch.
        each(clone(this._listeners), listener => { listener.apply(this, args) })
    },
}, {
    mixin(target: any) {
        for (const name of keys) target[name] = Emitter.prototype[name]
        target._listeners = target._listeners || []
    },
}) as unknown as typeof SingleEmitter

type Emitter = SingleEmitter
export = Emitter
