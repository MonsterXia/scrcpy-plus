// SPDX-License-Identifier: MIT
/// <reference lib="es2015.promise" />
/* module
 * env: node
 * since: 1.1.0
 */
import toArr = require('./toArr')

type Probe = {
    unref(): void
    on(event: 'error', callback: (error: Error) => void): void
    listen(options: { port: number; host?: string }, callback: () => void): void
    address(): { port: number }
    close(callback: () => void): void
}
declare function require(id: 'net'): { createServer(): Probe }
const net = require('net')

function probe(port: number, host?: string): Promise<number> {
    return new Promise((resolve, reject) => {
        const server = net.createServer()
        server.unref()
        server.on('error', reject)
        server.listen(host ? { port, host } : { port }, () => {
            const actual = server.address().port
            // Report only after releasing our listening socket to the caller.
            server.close(() => resolve(actual))
        })
    })
}

function getPort(port?: number | number[], host?: string): Promise<number> {
    // toArr returns a supplied array by reference. The appended zero is an
    // observable part of the existing API (and may throw on a frozen array).
    const candidates = toArr(port) as number[]
    candidates.push(0)
    return candidates.reduce<Promise<number>>((previous, next) => previous.catch(() => probe(next, host)), Promise.reject())
}

export = getPort
