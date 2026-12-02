// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.4.8
 */
function levenshtein(a: string, b: string): number {
    if (a === b) return 0
    if (a.length > b.length) [a, b] = [b, a]

    let aEnd = a.length
    let bEnd = b.length
    if (!aEnd) return bEnd
    if (!bEnd) return aEnd

    // Trim equal margins without allocating substring copies. Compare UTF-16
    // code units, including lone surrogates, rather than Unicode code points.
    while (aEnd > 0 && a.charCodeAt(aEnd - 1) === b.charCodeAt(bEnd - 1)) {
        aEnd--
        bEnd--
    }
    let start = 0
    while (start < aEnd && a.charCodeAt(start) === b.charCodeAt(start)) start++
    const height = aEnd - start
    const width = bEnd - start
    if (!height) return width

    // One row of costs is sufficient. Each cell uses the previous row's
    // diagonal and top, and the current row's left edge. Scratch state is local.
    const row = [0]
    const target: number[] = []
    for (let column = 0; column < width; column++) {
        target[column] = b.charCodeAt(start + column)
        row[column + 1] = column + 1
    }
    let distance = 0
    for (let index = 0; index < height; index++) {
        let diagonal = row[0]
        row[0] = distance = index + 1
        const unit = a.charCodeAt(start + index)
        for (let column = 0; column < width; column++) {
            const above = row[column + 1]
            if (unit === target[column]) {
                distance = diagonal
            } else {
                const adjacent = distance < above ? distance : above
                distance = (adjacent < diagonal ? adjacent : diagonal) + 1
            }
            row[column + 1] = distance
            diagonal = above
        }
    }
    return distance
}

export = levenshtein
