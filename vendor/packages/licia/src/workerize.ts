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
        const fail = (reason: any) => {
            const message = reason && typeof reason.message === 'string' ? reason.message : String(reason)
            postMessage([id, message])
        }
        const reply = (value: any) => {
            try { postMessage([id, null, value]) } catch (error) { fail(error) }
        }
        try {
            const result = fn.apply(fn, args)
            if (result && typeof result.then === 'function') result.then(reply, fail)
            else reply(result)
        } catch (error) {
            fail(error)
        }
    }
}

function workerize(fn: types.AnyFn): types.AnyFn {
    const source = 'onmessage = (' + toSrc(handleWorkerCalls) + ')(' + toSrc(fn) + ');'
    const worker = new Worker(createUrl(source))
    const pending: {
        [id: string]: { resolve: (value: any) => void; reject: (error: any) => void }
    } = {}

    let terminalError: Error | undefined
    const stop = (error: Error) => {
        terminalError = error
        for (const id of Object.keys(pending)) {
            pending[id].reject(error)
            delete pending[id]
        }
        worker.terminate()
    }
    worker.onerror = event => stop(new Error(event.message || 'Worker failed'))
    worker.onmessageerror = () => stop(new Error('Worker response could not be decoded'))

    worker.onmessage = ({ data: [id, error, value] }: MessageEvent<WorkerReply>) => {
        const call = pending[id]
        if (!call) return
        delete pending[id]
        if (isStr(error)) call.reject(new Error(error))
        else if (error) call.reject(error)
        else call.resolve(value)
    }

    return (...args: any[]) => {
        const id = uniqId('workerize')
        const PromiseImpl: typeof Promise = root.Promise
        return new PromiseImpl((resolve, reject) => {
            if (terminalError) { reject(terminalError); return }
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
