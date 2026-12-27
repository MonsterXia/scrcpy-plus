// SPDX-License-Identifier: MIT
/* module
 * env: node
 * since: 1.22.0
 */
declare const process: { kill(pid: number, signal: 0): boolean }

function isRunning(pid: number): boolean {
    const permissionDenied = 'EPERM'
    try { return process.kill(pid, 0) }
    catch (error) { return (error as { code?: string }).code === permissionDenied }
}

export = isRunning
