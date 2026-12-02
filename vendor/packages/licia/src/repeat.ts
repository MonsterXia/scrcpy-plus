// SPDX-License-Identifier: MIT
function repeat(str: string, n: number): string {
    if (n < 1) return ''

    let result = ''
    let block = str
    // Preserve the signed 32-bit shifts used by the existing public API.
    // A native repeat call would handle negative and very large counts differently.
    let count = n
    while (count > 0) {
        if ((count & 1) !== 0) result += block
        count >>= 1
        block += block
    }
    return result
}

export = repeat
