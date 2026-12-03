// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.42.0
 */
import Emitter = require('./Emitter')
import Class = require('./Class')
import remove = require('./remove')
import some = require('./some')

interface Channel extends Emitter {
  send(msg: any): void
  connect(channel: Channel): void
  disconnect(channel: Channel): void
  isConnected(channel: Channel): boolean
  destroy(): void
}

interface ConnectedChannel extends Channel {
  _connections: Channel[]
}

const Channel = (Emitter as unknown as typeof Class.IConstructor).extend({
  className: 'Channel',
  initialize(this: ConnectedChannel) {
    this._connections = []
    const base = Emitter.prototype as Emitter & { initialize(): void }
    base.initialize.call(this)
  },
  send(this: ConnectedChannel, msg: any) {
    const peers = this._connections
    // Keep the initial length and read each slot at delivery time.
    for (let index = 0, count = peers.length; index < count; index++) {
      peers[index].emit('message', msg, this)
    }
  },
  connect(this: ConnectedChannel, peer: Channel) {
    if (!this.isConnected(peer)) {
      this._connections.push(peer)
      peer.connect(this)
    }
  },
  disconnect(this: ConnectedChannel, peer: Channel) {
    if (this.isConnected(peer)) {
      remove(this._connections, item => item === peer)
      peer.disconnect(this)
    }
  },
  isConnected(this: ConnectedChannel, peer: Channel) {
    if (peer === this) throw new Error('Channel cannot be connected to itself.')
    return some(this._connections, item => item === peer)
  },
  destroy(this: ConnectedChannel) {
    const peers = this._connections
    for (let index = 0, count = peers.length; index < count; index++) {
      this.disconnect(peers[index])
    }
  },
}, {}) as unknown as {
  new(): Channel
  mixin: typeof Emitter.mixin
}

export = Channel
