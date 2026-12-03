// SPDX-License-Identifier: MIT
/* module
 * env: node
 */
import isFn = require('./isFn')
import noop = require('./noop')
import type types = require('./types')

type Failure = Error & { code?: string }
type Complete = (failure: Failure | null) => void
type Stats = { isDirectory(): boolean }
declare function require(name: 'path'): { resolve(path: string): string; dirname(path: string): string }
declare function require(name: 'fs'): {
    mkdir(path: string, mode: number | undefined, cb: Complete): void
    stat(path: string, cb: (error: Failure | null, data: Stats) => void): void
    mkdirSync(path: string, mode: number): void
    statSync(path: string): Stats
}
const fs = require('fs')
const path = require('path')
const defaultMode = 0o777

function mkdir(dir: string, mode?: number, cb?: types.AnyFn): void
function mkdir(dir: string, cb?: types.AnyFn): void
function mkdir(dir: string, modeOrCallback?: number | types.AnyFn, callback?: types.AnyFn): void {
    const short = isFn(modeOrCallback)
    const mode = short ? defaultMode : modeOrCallback as number | undefined
    const done = (short ? modeOrCallback as types.AnyFn : callback) || noop
    const target = path.resolve(dir)
    fs.mkdir(target, mode, failure => {
        if (!failure) return done()
        if (failure.code === 'ENOENT') {
            mkdir(path.dirname(target), mode, (parentFailure: Failure | null) => {
                if (parentFailure) done(parentFailure)
                else mkdir(target, mode, done)
            })
            return
        }
        fs.stat(target, (statError, data) => {
            if (statError || !data.isDirectory()) done(statError)
            else done()
        })
    })
}

namespace mkdir {
    export function sync(dir: string, mode?: number): void
    export function sync(dir: string, ...args: [mode?: number]): void {
        const mode = args[0] === undefined ? defaultMode : args[0]
        const target = path.resolve(dir)
        try { fs.mkdirSync(target, mode); return }
        catch (failure) {
            if ((failure as Failure).code === 'ENOENT') {
                mkdir.sync(path.dirname(target), mode)
                mkdir.sync(target, mode)
                return
            }
            let exists = false
            try { exists = fs.statSync(target).isDirectory() } catch { /* Retain the mkdir error. */ }
            if (!exists) throw failure
        }
    }
}

export = mkdir
