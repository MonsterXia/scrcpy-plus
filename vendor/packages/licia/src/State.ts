// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
import Emitter = require('./Emitter')
import each = require('./each')
import toArr = require('./toArr')

interface State extends Emitter {
  is(state: string): boolean
  [event: string]: any
}

interface Transition {
  from: string | string[]
  to: string
}

function transition(name: string, rule: Transition) {
  const allowed = toArr(rule.from) as string[]
  const destination = rule.to
  return function (this: State, ...args: any[]) {
    for (let i = 0, length = allowed.length; i < length; i++) {
      if (allowed[i] === this.current) {
        this.current = destination
        this.emit(name, ...args)
        return
      }
    }
    this.emit('error', new Error(this.current + ' => ' + destination + ' error'), name)
  }
}

// Legacy Class subclasses initialize through the instance's callSuper hook.
const base = Emitter as typeof Emitter & { extend(methods: object): unknown }
const State = base.extend({
  className: 'State',
  initialize(this: State, initial: string, events: Record<string, Transition>) {
    this.callSuper(Emitter, 'initialize')
    this.current = initial
    each(events, (rule, name) => { this[name] = transition(name, rule) })
  },
  is(this: State, state: string) {
    return this.current === state
  },
}) as {
  new(initial: string, events: any): State
  prototype: State
  // Historical declaration inherits this static, though Class extends the prototype only.
  mixin: typeof Emitter.mixin
}

export = State
