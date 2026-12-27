// SPDX-License-Identifier: MIT
/* module
 * since: 1.20.0
 */
import defaults = require('./defaults')

type Options = { ellipsis?: string; separator?: string }

function truncate(txt: string, width: number, options?: {
    ellipsis?: string
    separator: string
}): string
function truncate(txt: string, width: number, ...args: [options?: Options]): string {
    const [options = {}] = args
    // Defaults are applied to the supplied object even if no cut is needed.
    const { ellipsis, separator } = defaults(options, { ellipsis: '...' })
    if (width > txt.length) return txt
    const end = width - ellipsis.length
    if (end < 1) return ellipsis

    let prefix = txt.slice(0, end)
    if (separator !== undefined && txt.indexOf(separator, end) !== end) {
        const lastBoundary = prefix.lastIndexOf(separator)
        if (lastBoundary >= 0) prefix = prefix.slice(0, lastBoundary)
    }
    return prefix + ellipsis
}

export = truncate
