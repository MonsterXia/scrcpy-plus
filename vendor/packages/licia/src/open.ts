// SPDX-License-Identifier: MIT
/* module
 * env: node
 * test: manual
 * since: 1.2.0
 */
import isWindows = require('./isWindows')

declare function require(id: 'child_process'): {
    spawn(command: string, args: string[]): { unref(): void }
}
const childProcess = require('child_process')

const open = function exports(target: string): any {
    const child = isWindows
        ? childProcess.spawn('cmd', ['/c', 'start', '""', '/b', target])
        : childProcess.spawn('open', [target])
    child.unref()
    return child
}

export = open
