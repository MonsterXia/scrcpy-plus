// SPDX-License-Identifier: MIT
/* module
 * env: all
 */
import Class = require('./Class')
import type types = require('./types')

declare class ReduceStore {
    constructor(reducer: types.AnyFn, initialState: any)
    subscribe(listener: types.AnyFn): types.AnyFn
    dispatch(action: any): any
    getState(): any
}

type Listener = types.AnyFn
interface Host {
    _reducer: types.AnyFn
    _state: any
    _curListeners: Listener[]
    _nextListeners: Listener[]
    _ensureCanMutateNextListeners(): void
}

const ReduceStoreConstructor = Class({
    initialize: function ReduceStore(this: Host, reducer: types.AnyFn, initialState: any) {
        this._reducer = reducer
        this._state = initialState
        this._curListeners = this._nextListeners = []
    },
    subscribe(this: Host, listener: Listener) {
        this._ensureCanMutateNextListeners()
        this._nextListeners.push(listener)
        let active = true
        return () => {
            if (!active) return
            active = false
            this._ensureCanMutateNextListeners()
            const pending = this._nextListeners
            // The old API removes every copy of the callback, not just this registration.
            for (let i = 0; i < pending.length;) {
                if (pending[i] === listener) pending.splice(i, 1)
                else i++
            }
        }
    },
    dispatch(this: Host, action: any) {
        this._state = this._reducer(this._state, action)
        const snapshot = this._curListeners = this._nextListeners
        for (let i = 0, count = snapshot.length; i < count; i++) snapshot[i]()
        return action
    },
    getState(this: Host) {
        return this._state
    },
    _ensureCanMutateNextListeners(this: Host) {
        if (this._nextListeners === this._curListeners) {
            this._nextListeners = this._curListeners.slice()
        }
    },
}) as unknown as typeof ReduceStore

type ReduceStoreConstructor = ReduceStore
export = ReduceStoreConstructor
