// SPDX-License-Identifier: MIT
function escapeRegExp(str: string): string {
    // Match all non-ASCII-word units, not just RegExp metacharacters.
    return str.replace(/[^A-Za-z0-9_]/g, '\\$&')
}

export = escapeRegExp
