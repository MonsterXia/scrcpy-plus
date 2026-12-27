// SPDX-License-Identifier: MIT
import isBrowser = require('./isBrowser')
import now = require('./now')
import type types = require('./types')

type Frame = (cb: types.AnyFn) => number
type Cancel = (id: number) => void
type Raf = Frame & { cancel: Cancel }
type Host = Window & Record<string, Frame | Cancel | undefined>

function fromHost(): { frame?: Frame; cancel?: Cancel } {
    if (!isBrowser) return {}
    const host = window as unknown as Host
    let frame = host.requestAnimationFrame as Frame | undefined
    let cancel = host.cancelAnimationFrame as Cancel | undefined
    for (const prefix of ['ms', 'moz', 'webkit', 'o']) {
        if (frame) break
        frame = host[prefix + 'RequestAnimationFrame'] as Frame | undefined
        cancel = (host[prefix + 'CancelAnimationFrame'] || host[prefix + 'CancelRequestAnimationFrame']) as Cancel | undefined
    }
    if (frame) return { frame: frame.bind(host), cancel: cancel!.bind(host) }
    return { cancel }
}

function fromTimer(): Frame {
    let deadline = 0
    return callback => {
        const current = now()
        const interval = Math.max(0, 16 - (current - deadline))
        const at = current + interval
        const id = setTimeout(() => { callback(at) }, interval)
        deadline = at
        return id
    }
}

const native = fromHost()
const raf = (native.frame || fromTimer()) as Raf
raf.cancel = native.cancel || (id => { clearTimeout(id) })
export = raf
