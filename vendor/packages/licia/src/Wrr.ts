// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.21.0
 * callMode: legacy
 */

import Class = require('./Class')
import filter = require('./filter')
import gcd = require('./gcd')
import map = require('./map')
import max = require('./max')
import reduce = require('./reduce')

declare class Wrr {
    size: number
    set(val: any, weight: number): void
    get(val: any): number | void
    remove(val: any): void
    clear(): void
    next(): any
}

type Peer = { val: any; weight: number }
type State = Wrr & { _peers: Peer[]; _i: number; _cw: number; _maxS: number; _gcdS: number; _reset(): void }

function lookup(peers: Peer[], size: number, value: any): Peer | undefined {
    for (let index = 0; index < size; index++) {
        const peer = peers[index]
        if (peer.val === value) return peer
    }
}

const WrrConstructor = Class({
    initialize: function Wrr(this: State) { this._peers = [] },
    set(this: State, val: any, weight: number) {
        if (typeof weight !== 'number' || !isFinite(weight) || weight < 0) {
            throw new RangeError('Weight must be a finite non-negative number')
        }
        const peers = this._peers
        const existing = lookup(peers, this.size, val)
        if (existing) existing.weight = weight
        else peers.push({ val, weight })
        this._reset()
    },
    get(this: State, val: any) {
        const peer = lookup(this._peers, this.size, val)
        return peer === undefined ? undefined : peer.weight
    },
    remove(this: State, val: any) {
        this._peers = filter(this._peers, (peer: Peer) => peer.val !== val)
        this._reset()
    },
    next(this: State) {
        const { _peers: peers, size } = this
        if (size === 0) return undefined
        // One full scan uses the current weight band. Advance the band on wrap.
        for (;;) {
            this._i = (this._i + 1) % size
            if (this._i === 0) {
                this._cw -= this._gcdS
                if (this._cw <= 0) this._cw = this._maxS
            }
            if (this._cw === 0) return undefined
            if (peers[this._i].weight >= this._cw) return peers[this._i].val
        }
    },
    clear(this: State) {
        this._peers = []
        this._reset()
    },
    _reset(this: State) {
        const peers = this._peers
        this.size = peers.length
        const weights = map(peers, (peer: Peer) => peer.weight)
        this._i = -1
        this._cw = 0
        this._maxS = max.apply(null, weights)
        this._gcdS = reduce(weights, (divisor: number, weight: number) => gcd(divisor, weight), 0)
    },
}) as unknown as typeof Wrr

type WrrConstructor = Wrr
export = WrrConstructor
