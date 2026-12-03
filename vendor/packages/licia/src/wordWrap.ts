// SPDX-License-Identifier: MIT
/* module
 * since: 1.27.0
 */
import map = require('./map')
import trim = require('./trim')

const wordBoundary = /(\S+\s+)/

function wrapLine(text: string, width: number): string {
    const chunks: string[] = []
    for (const word of text.split(wordBoundary)) {
        if (trim(word) === '') continue
        if (word.length > width) {
            // Preserve JS dot semantics: CR and Unicode line separators are
            // excluded when slicing long runs, even though only LF splits lines.
            const pieces = word.match(new RegExp(`.{1,${width}}`, 'g'))
            if (pieces) for (const piece of pieces) chunks.push(piece)
        } else {
            chunks.push(word)
        }
    }
    if (chunks.length === 0) return ''

    const lines: string[] = []
    let line = chunks[0]
    for (let index = 1; index < chunks.length; index++) {
        const piece = chunks[index]
        if (line.length + piece.length > width) {
            if (trim(line) !== '') lines.push(line)
            line = piece
        } else {
            line += piece
        }
    }
    lines.push(line)
    return lines.join('\n')
}

function wordWrap(txt: string, width: number): string {
    return map(txt.split('\n'), line => wrapLine(line, width)).join('\n')
}

export = wordWrap
