// SPDX-License-Identifier: MIT
/* module
 * env: browser
 * since: 1.5.2
 * callMode: legacy
 */
import Emitter = require('./Emitter')

declare class MediaQuery extends Emitter {
  constructor(query: string)
  setQuery(query: string): void
  isMatch(): boolean
}

interface Instance extends MediaQuery {
  _mql?: MediaQueryList
  _listener: () => void
  callSuper(parent: typeof Emitter, method: 'initialize'): void
}
const emitter = Emitter as typeof Emitter & { extend(methods: object): typeof MediaQuery }
const Query = emitter.extend({
  className: 'MediaQuery',
  initialize(this: Instance, query: string) {
    this.callSuper(Emitter, 'initialize')
    this._listener = () => this.emit(this.isMatch() ? 'match' : 'unmatch')
    this.setQuery(query)
  },
  setQuery(this: Instance, query: string) {
    // Retain the legacy Listener API and detach the exact registered function.
    if (this._mql) this._mql.removeListener(this._listener)
    this._mql = window.matchMedia(query)
    this._mql.addListener(this._listener)
  },
  isMatch(this: Instance) { return this._mql!.matches },
})

type Query = MediaQuery
export = Query
