// SPDX-License-Identifier: MIT
/* module
 * env: node
 * since: 1.4.4
 */
import isWindows = require('./isWindows')

declare function require(id: 'child_process'): {
    spawnSync(command: string, args: Array<string | number>, options: { stdio: 'ignore' }): unknown
}
declare const process: { kill(pid: number, signal: 'SIGKILL'): unknown }
const childProcess = require('child_process')

const kill = function exports(pid: number): void {
    try {
        if (isWindows) childProcess.spawnSync('taskkill', ['/pid', pid, '/T', '/F'], { stdio: 'ignore' })
        else process.kill(pid, 'SIGKILL')
    } catch {
        // A missing process or unavailable command is intentionally ignored.
    }
}

export = kill
