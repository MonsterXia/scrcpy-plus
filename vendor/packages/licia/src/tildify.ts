// SPDX-License-Identifier: MIT
/* module
 * env: node
 * since: 1.40.0
 */
import startWith = require('./startWith')

declare function require(module: 'path'): { normalize(value: string): string; sep: string }
declare function require(module: 'os'): { homedir(): string }

const hostPath = require('path')
const home = require('os').homedir()

function tildify(path: string): string {
    const normalizedPath = hostPath.normalize(path)
    const separator = hostPath.sep
    // The added boundary makes the home directory itself match, without
    // mistaking a sibling with the same prefix for part of the home directory.
    const normalized = normalizedPath + separator
    const result = startWith(normalized, home)
        ? normalized.replace(home + separator, '~' + separator)
        : normalized
    return result.slice(0, -1)
}

export = tildify
