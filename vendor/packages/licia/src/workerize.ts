// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import createUrl = require('./createUrl')
import isStr = require('./isStr')
import root = require('./root')
import toSrc = require('./toSrc')
import uniqId = require('./uniqId')
import type types = require('./types')

type WorkerRequest = [id: string, args: any[]]
type WorkerReply = [id: string, error: any, value?: any]

declare const postMessage: (reply: WorkerReply) => void

// The emitted function runs in the worker and has access only to its arguments
// and the worker's globals. The supplied function must also be self-contained.
function handleWorkerCalls(fn: types.AnyFn) {
    return ({ data: [id, args] }: MessageEvent<WorkerRequest>) => {
        try {
            const result = fn.apply(fn, args)
            if (result && (typeof result === 'object' || typeof result === 'function') &&
                typeof result.then === 'function' && typeof result.catch === 'function') {
                result.then(
                    (value: any) => postMessage([id, null, value]),
                    (error: Error) => postMessage([id, error.message]),
                )
            } else {
                postMessage([id, null, result])
            }
        } catch (error) {
            postMessage([id, (error as Error).message])
        }
    }
}

function workerize(fn: types.AnyFn): types.AnyFn {
    const source = 'onmessage = (' + toSrc(handleWorkerCalls) + ')(' + toSrc(fn) + ');'
    const worker = new Worker(createUrl(source))
    const pending: {
        [id: string]: { resolve: (value: any) => void; reject: (error: any) => void }
    } = {}

    worker.onmessage = ({ data: [id, error, value] }: MessageEvent<WorkerReply>) => {
        const call = pending[id]
        delete pending[id]
        if (isStr(error)) call.reject(new Error(error))
        else if (error) call.reject(error)
        else call.resolve(value)
    }

    return (...args: any[]) => {
        const id = uniqId('workerize')
        const PromiseImpl: typeof Promise = root.Promise
        return new PromiseImpl((resolve, reject) => {
            pending[id] = { resolve, reject }
            try {
                worker.postMessage([id, args])
            } catch (error) {
                delete pending[id]
                reject(error)
            }
        })
    }
}

export = workerize
