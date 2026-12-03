// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
import Class = require('./Class')
import uniqId = require('./uniqId')

type Callback = (...args: any[]) => any

interface Dispatcher {
  dispatch(payload: any): any
  // The original declaration omits the token returned by CommonJS.
  register(cb: Callback): void
  waitFor(ids: string[]): void
  unregister(id: string): void
  isDispatching(): boolean
}

interface Registry {
  _callbacks: Record<string, Callback>
  _isPending: Record<string, boolean>
  _isDispatching: boolean
  _pendingPayload?: any
}

function deliver(registry: Registry, id: string) {
  if (registry._isPending[id]) return
  registry._isPending[id] = true
  registry._callbacks[id](registry._pendingPayload)
}

const Dispatcher = Class({
  className: 'Dispatcher',
  initialize(this: Registry) {
    this._callbacks = {}
    this._isPending = {}
    this._isDispatching = false
  },
  register(this: Registry, cb: Callback) {
    const token = uniqId('ID_')
    this._callbacks[token] = cb
    return token
  },
  unregister(this: Registry, id: string) {
    delete this._callbacks[id]
  },
  isDispatching(this: Registry) {
    return this._isDispatching
  },
  waitFor(this: Registry, ids: string[]) {
    for (let i = 0, count = ids.length; i < count; i++) deliver(this, ids[i])
  },
  dispatch(this: Registry, payload: any) {
    for (const id in this._callbacks) this._isPending[id] = false
    this._pendingPayload = payload
    this._isDispatching = true
    for (const id in this._callbacks) deliver(this, id)
    // A thrown callback leaves the active delivery visible until the next dispatch.
    delete this._pendingPayload
    this._isDispatching = false
  },
}) as unknown as { new(): Dispatcher; prototype: Dispatcher }

export = Dispatcher
