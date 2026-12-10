// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */

function fill(list: any[], val: any, start?: number, end?: number): any[] {
    const length = list.length
    if (!length) return []
    let index = start === undefined ? 0 : start
    const boundary = end === undefined ? length : end
    // Explicit bounds are not clamped or interpreted as offsets from the end.
    while (index < boundary) {
        if ((typeof boundary === 'number' && boundary > 9007199254740992) ||
            (typeof index === 'number' && index + 1 === index)) {
            throw new RangeError('Cannot fill array with an unbounded range')
        }
        list[index++] = val
    }
    return list
}

export = fill
