// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.17.0
 * callMode: legacy
 */
import Class = require('./Class')
import safeGet = require('./safeGet')
import defineProp = require('./defineProp')
import isStr = require('./isStr')

declare class Delegator {
  constructor(host: object, target: object | string)
  method(name: string, target?: string): Delegator
  getter(name: string, target?: string): Delegator
  setter(name: string, target?: string): Delegator
  access(name: string, target?: string): Delegator
}
interface Host extends Delegator {
  _host: Record<string, any>
  _target: Record<string, any>
}

const Delegate = Class({
  initialize: function Delegator(this: Host, host: object, target: object | string) {
    this._host = host as Host['_host']
    this._target = isStr(target) ? safeGet(host, target) : target as Host['_target']
  },
  method(this: Host, name: string, targetName?: string) {
    const target = this._target
    const method = target[targetName || name]
    this._host[name] = function () { return method.apply(target, arguments) }
    return this
  },
  getter(this: Host, name: string, targetName?: string) {
    const target = this._target
    const key = targetName || name
    defineProp(this._host, name, { get() { return target[key] }, configurable: true })
    return this
  },
  setter(this: Host, name: string, targetName?: string) {
    const target = this._target
    const key = targetName || name
    defineProp(this._host, name, { set(value) { return (target[key] = value) }, configurable: true })
    return this
  },
  access(this: Host, name: string, targetName?: string) {
    return this.getter(name, targetName).setter(name, targetName)
  },
}) as unknown as typeof Delegator

type Delegate = Delegator
export = Delegate
