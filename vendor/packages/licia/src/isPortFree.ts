// SPDX-License-Identifier: MIT
/// <reference lib="es2015.promise" />
/* module
 * env: node
 * since: 1.5.2
 */
type Address = { port: number; host?: string }
type SocketProbe = {
    unref(): void
    on(event: 'error', cb: () => void): void
    listen(options: Address, cb: () => void): void
    close(cb: () => void): void
}
declare function require(name: 'net'): { createServer(): SocketProbe }
const net = require('net')

function isPortFree(port: number, host?: string): Promise<boolean> {
    return new Promise<boolean>(resolved => {
        const probe = net.createServer()
        const onListen = () => { probe.close(() => resolved(true)) }
        probe.unref()
        probe.on('error', () => resolved(false))
        probe.listen(host ? { port, host } : { port }, onListen)
    })
}

export = isPortFree
