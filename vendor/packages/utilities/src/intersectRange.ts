// SPDX-License-Identifier: MIT
declare namespace intersectRange {
    interface IRange {
        start: number
        end: number
    }
}

function intersectRange(a: intersectRange.IRange, b: intersectRange.IRange): intersectRange.IRange | void {
    const ascending = a.start < b.start
    const earlier = ascending ? a : b
    const later = earlier === a ? b : a
    if (earlier.end < later.start) return
    // Use the endpoints themselves rather than normalizing/coercing them.
    const start = later.start
    const end = earlier.end < later.end ? earlier.end : later.end
    return { start, end }
}

export = intersectRange
