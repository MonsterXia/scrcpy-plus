// SPDX-License-Identifier: MIT
/* module
 * env: node
 */
import noop = require('./noop')
import parallel = require('./parallel')
import type types = require('./types')

type Done = (error: Error | null) => void
type Stats = { isDirectory(): boolean }
declare function require(name: 'path'): { resolve(...path: string[]): string }
declare function require(name: 'fs'): {
    lstat(path: string, cb: (error: Error | null, data: Stats) => void): void
    readdir(path: string, cb: (error: Error | null, names: string[]) => void): void
    unlink(path: string, cb: Done): void
    rmdir(path: string, cb: Done): void
}
const fs = require('fs')
const path = require('path')

function rmdir(dir: string, cb?: types.AnyFn): void {
    const complete = cb || noop
    const target = path.resolve(dir)
    const finish = (failure: Error | null) => failure ? complete(failure) : complete()
    fs.lstat(target, (error, status) => {
        if (error) return complete(error)
        if (!status.isDirectory()) return fs.unlink(target, finish)
        fs.readdir(target, (readError, names) => {
            if (readError) return complete(readError)
            const removals: types.AnyFn[] = []
            const length = names.length
            for (let index = 0; index < length; ++index) {
                const child = path.resolve(target, names[index])
                removals.push((next: types.AnyFn) => rmdir(child, next))
            }
            parallel(removals, (removeError: Error | null) => {
                if (removeError) complete(removeError)
                else fs.rmdir(target, finish)
            })
        })
    })
}

export = rmdir
