// SPDX-License-Identifier: MIT
/* module
 * env: all
 */

function splitPath(path: string): { dir: string; name: string; ext: string } {
    const trimmed = path.replace(/[\\/]+$/, '')
    const start = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\')) + 1
    const name = trimmed.slice(start)
    const dot = name.lastIndexOf('.')
    // Leading dots are part of the name. A second dot can start an
    // extension except for the special parent directory name itself.
    const ext = dot > 0 && name !== '..' ? name.slice(dot) : ''
    return { dir: trimmed.slice(0, start), name, ext }
}

export = splitPath
