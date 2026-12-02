// SPDX-License-Identifier: MIT
/* module
 * since: 1.23.0
 */
import escapeRegExp = require('./escapeRegExp')

function replaceAll(str: string, substr: string, newSubstr: string): string {
    // Keep RegExp replacement semantics: substitution tokens and zero-length
    // matches at UTF-16 boundaries, not split/join's empty-needle behavior.
    return str.replace(new RegExp(escapeRegExp(substr), 'g'), newSubstr)
}

export = replaceAll
