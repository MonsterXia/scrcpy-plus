// SPDX-License-Identifier: MIT
/* module
 * since: 1.38.0
 */
function stripBom(str: string): string {
    // Skip at most one leading UTF-16 BOM, not every occurrence.
    return str.charCodeAt(0) === 0xfeff ? str.slice(1) : str
}

export = stripBom
