// SPDX-License-Identifier: MIT
function splitCase(str: string): string[] {
    // Capital letters start a new part even within an acronym. Only the
    // documented separators (including ASCII space, not all whitespace) split.
    const normalized = str.replace(/[A-Z]/g, '-$&').toLowerCase()
    return normalized.replace(/[-_. ]+/g, '-').replace(/^-|-$/g, '').split('-')
}

export = splitCase
