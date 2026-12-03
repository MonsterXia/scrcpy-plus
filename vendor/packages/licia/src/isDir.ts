// SPDX-License-Identifier: MIT
/// <reference lib="es2015.promise" />
/* module
 * env: node
 * since: 1.28.0
 */
import root = require('./root')

type StatError = Error & { code?: string }
type Stats = { isDirectory(): boolean }
declare function require(name: 'fs'): { stat(path: string, done: (error: StatError | null, data: Stats) => void): void }
const fs = require('fs')

function isDir(path: string): Promise<boolean> {
    const RuntimePromise: PromiseConstructor = root.Promise
    return new RuntimePromise((resolve, reject) => {
        fs.stat(path, (error, info) => {
            if (error && error.code !== 'ENOENT') reject(error)
            else resolve(error ? false : info.isDirectory())
        })
    })
}

export = isDir
