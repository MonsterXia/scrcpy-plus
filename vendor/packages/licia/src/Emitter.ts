// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
import Class = require('./Class')
import once = require('./once')

type Listener = (...args: any[]) => any

// The published declarations allow chaining even though missing events return undefined.
interface Emitter {
  on(event: string, listener: Listener): Emitter
  off(event: string, listener: Listener): Emitter
  once(event: string, listener: Listener): Emitter
  emit(event: string, ...args: any[]): Emitter
  removeAllListeners(event?: string): Emitter
}

interface EventHost extends Emitter {
  _events: Record<string, Listener[]>
}

const methods = {
  className: 'Emitter',
  initialize(this: EventHost) {
    this._events = this._events || {}
  },
  on(this: EventHost, event: string, listener: Listener) {
    const events = this._events
    if (!events[event]) events[event] = []
    events[event].push(listener)
    return this
  },
  off(this: EventHost, event: string, listener: Listener) {
    if (!Object.prototype.hasOwnProperty.call(this._events, event)) return
    const listeners = this._events[event]
    const index = listeners.indexOf(listener)
    if (index !== -1) listeners.splice(index, 1)
    return this
  },
  once(this: EventHost, event: string, listener: Listener) {
    this.on(event, once(listener))
    return this
  },
  emit(this: EventHost, event: string, ...args: any[]) {
    if (!Object.prototype.hasOwnProperty.call(this._events, event)) return
    for (const listener of this._events[event].slice()) listener.apply(this, args)
    return this
  },
  removeAllListeners(this: EventHost, event?: string) {
    if (event) delete this._events[event]
    else this._events = {}
    return this
  },
}

// Class supplies extend, callSuper and the callable ES5 constructor used by older modules.
const Emitter = Class(methods, {
  mixin(target: any) {
    const keys: (keyof Emitter)[] = ['on', 'off', 'once', 'emit', 'removeAllListeners']
    for (const key of keys) target[key] = Emitter.prototype[key]
    target._events = target._events || {}
  },
}) as unknown as {
  new(): Emitter
  prototype: Emitter
  mixin(obj: any): any
}

export = Emitter
