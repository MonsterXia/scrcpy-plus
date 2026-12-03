// SPDX-License-Identifier: MIT
const absoluteRoot = /^(?:[a-z]+:)?[\\/]/i
function isRelative(path: string): boolean {
    // Detect an explicit slash root; drive-relative paths such as C:file are
    // intentionally accepted here even on non-Windows hosts.
    return absoluteRoot.test(path) === false
}

export = isRelative
