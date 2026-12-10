// SPDX-License-Identifier: MIT
/* module
 * env: browser
 * since: 1.22.0
 * test: manual
 * callMode: legacy
 */
import defaults = require('./defaults')
import Emitter = require('./Emitter')

interface Options {
  protocols?: string | string[]
  reconnect?: boolean
}
declare class Socket extends Emitter {
  constructor(url: string, options?: Options)
  send(message: any): void
  close(code?: number, reason?: string): void
  connect(): void
}
interface State extends Socket {
  _options: Required<Options>
  _url: string
  _ws: WebSocket
  callSuper(parent: typeof Emitter, method: string): void
}

const defaultOptions = { protocols: [] as string[], reconnect: true }
const factory = Emitter as typeof Emitter & { extend(methods: object): unknown }
const SocketConstructor = factory.extend({
  initialize: function Socket(this: State, url: string, ...[options = {}]: [Options?]) {
    this.callSuper(Emitter, 'initialize')
    this._options = defaults(options, defaultOptions)
    this._url = url
    this.connect()
  },
  send(this: State, message: any) { this._ws.send(message) },
  close(this: State, code?: number, reason?: string) { this._ws.close(code || 1000, reason) },
  connect(this: State) {
    const config = this._options
    const transport = new WebSocket(this._url, config.protocols)
    const previous = this._ws
    this._ws = transport
    if (previous && previous.readyState < 2) previous.close()
    transport.onmessage = event => { if (this._ws === transport) this.emit('message', event) }
    transport.onopen = event => { if (this._ws === transport) this.emit('open', event) }
    transport.onclose = event => {
      if (this._ws !== transport) return
      const code = event.code
      // The new socket must already exist when close listeners run.
      if (code !== 1000 && code !== 1001 && code !== 1005 && config.reconnect) this.connect()
      this.emit('close', event)
    }
    transport.onerror = event => {
      if (this._ws !== transport) return
      const error = event as Event & { code?: string }
      if (error && error.code === 'ECONNREFUSED' && config.reconnect) this.connect()
      else this.emit('error', event)
    }
  },
}) as typeof Socket

type SocketConstructor = Socket
export = SocketConstructor
