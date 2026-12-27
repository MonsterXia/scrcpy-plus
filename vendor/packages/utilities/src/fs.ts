// SPDX-License-Identifier: MIT
/* module
 * env: node
 */
import promisify = require('./promisify')
import root = require('./root')
import toArr = require('./toArr')

type Method = (...args: any[]) => any
declare function require(id: 'fs'): Record<string, Method>

const nativeFs = require('fs')
const callbacks: Record<string, Method> = {}
const methods = [
    'access', 'appendFile', 'chmod', 'chown', 'close', 'fchmod', 'fchown', 'fdatasync',
    'fstat', 'fsync', 'ftruncate', 'futimes', 'link', 'lstat', 'mkdir', 'mkdtemp', 'open',
    'read', 'readFile', 'readdir', 'readlink', 'realpath', 'rename', 'rmdir', 'stat',
    'symlink', 'truncate', 'unlink', 'utimes', 'write', 'writeFile',
]
for (const name of methods) callbacks[name] = promisify(nativeFs[name])

// Unlike the other methods, the first argument of this callback is not an error.
callbacks.exists = function () {
    const args = toArr(arguments)
    return new root.Promise((resolve: (exists: boolean) => void) => {
        args.push(resolve)
        nativeFs.exists.apply(null, args)
    })
}

const fs = callbacks as {
    readFile(path: string, encoding: string): Promise<string>
    // @ts-ignore The package compiler excludes Node types; consumers supply the ambient Node Buffer.
    readFile(path: string): Promise<Buffer>
    exists(path: string): Promise<boolean>
    unlink(path: string): Promise<void>
    writeFile(path: string, data: string, options?: string): Promise<void>
    // @ts-ignore Same ambient Buffer as in the readFile overload.
    writeFile(path: string, data: Buffer): Promise<void>
    readdir(path: string): Promise<string[]>
    rmdir(path: string): Promise<void>
    [key: string]: any
}

export = fs
