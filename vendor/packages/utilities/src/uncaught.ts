// SPDX-License-Identifier: MIT
/* module
 * env: node browser
 * test: manual
 * since: 1.2.0
 */
import isBrowser = require('./isBrowser')
import SingleEmitter = require('./SingleEmitter')

declare const process: { on(event: string, listener: (error: unknown) => void): void }

let active = false
const uncaught = {
    start() { active = true },
    stop() { active = false },
} as {
    start(): void
    stop(): void
    addListener(fn: (err: Error) => void): void
    rmListener(fn: (err: Error) => void): void
    rmAllListeners(): void
}

SingleEmitter.mixin(uncaught)
const emitter = uncaught as typeof uncaught & Pick<SingleEmitter, 'emit'>

function callListeners(error: unknown): void {
    if (active) emitter.emit(error)
}

if (isBrowser) {
    window.addEventListener('error', event => {
        if (event.error) callListeners(event.error)
        else if (event.message) {
            const error = new Error(event.message)
            error.stack = `Error: ${event.message} \n at ${event.filename}:${event.lineno}:${event.colno}`
            callListeners(error)
        }
    })
    window.addEventListener('unhandledrejection', event => callListeners(event.reason))
} else {
    process.on('uncaughtException', callListeners)
    process.on('unhandledRejection', callListeners)
}

export = uncaught
