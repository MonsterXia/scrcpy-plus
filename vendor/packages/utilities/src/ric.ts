// SPDX-License-Identifier: MIT
/* module
 * env: browser
 * test: manual
 * since: 1.4.0
 * callMode: legacy
 */
import now = require('./now')
import root = require('./root')
import type types = require('./types')

type Idle = ((cb: types.AnyFn) => number) & { cancel(id: number): void }
function useTimer(callback: types.AnyFn): number {
    const queuedAt = now()
    return setTimeout(() => {
        callback({
            didTimeout: false,
            timeRemaining: () => Math.max(0, 50 - (now() - queuedAt)),
        })
    }, 1)
}

const ric: Idle = root.requestIdleCallback || useTimer
ric.cancel = root.cancelIdleCallback || ((id: number) => { clearTimeout(id) })
export = ric
