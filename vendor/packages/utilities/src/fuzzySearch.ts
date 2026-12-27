// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.5.0
 */
import isStr = require('./isStr')
import levenshtein = require('./levenshtein')
import map = require('./map')
import safeGet = require('./safeGet')

type SearchOptions = { caseSensitive?: boolean; key?: string | string[] }

function fuzzySearch(needle: string, haystack: any[], options?: {
    caseSensitive?: boolean
    key?: string | string[]
}): any[]
function fuzzySearch(needle: string, haystack: any[], ...args: [options?: SearchOptions]): any[] {
    const [options = {}] = args
    const query = options.caseSensitive ? needle : needle.toLowerCase()

    // Score every input before checking subsequences, as the original did.
    const scored = map(haystack, value => {
        let label = isStr(value) ? value : safeGet(value, options.key as string | string[]) || ''
        if (!options.caseSensitive) label = label.toLowerCase()
        return { label, value, distance: levenshtein(query, label) }
    })
    const matches: typeof scored = []
    for (const item of scored) {
        if (isSubsequence(query, item.label)) matches.push(item)
    }
    // Ties keep their input order. Only the private array is sorted.
    matches.sort((first, second) => first.distance - second.distance)
    return map(matches, item => item.value)
}

function isSubsequence(needle: string, label: string): boolean {
    const limit = label.length
    const length = needle.length
    if (length > limit) return false
    if (length === limit) return needle === label

    let cursor = 0
    for (let index = 0; index < length; index++) {
        const unit = needle.charCodeAt(index)
        for (;;) {
            if (!(cursor < limit)) return false
            if (label.charCodeAt(cursor++) === unit) break
        }
    }
    return true
}

export = fuzzySearch
