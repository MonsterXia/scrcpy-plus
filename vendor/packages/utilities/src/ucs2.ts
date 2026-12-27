// SPDX-License-Identifier: MIT
const textHost = String as StringConstructor & { fromCodePoint(...points: number[]): string }

function encode(points: number[]): string {
    // Limit the size of apply calls while retaining the native conversion
    // rules, including RangeError for an invalid point and lone surrogates.
    if (points.length < 32768) return textHost.fromCodePoint.apply(String, points)
    const pieces: string[] = []
    const limit = 32767
    const groups = Math.ceil(points.length / limit)
    const slices: number[][] = []
    for (let group = 0; group < groups; group++) {
        const start = group * limit
        slices.push(points.slice(start, start + limit))
    }
    for (const group of slices) pieces.push(textHost.fromCodePoint.apply(String, group))
    return pieces.join('')
}

function decode(text: string): number[] {
    const points: number[] = []
    const end = text.length
    for (let index = 0; index < end; index++) {
        const first = text.charCodeAt(index)
        if (first >= 0xd800 && first <= 0xdbff && index + 1 < end) {
            const second = text.charCodeAt(index + 1)
            if ((second & 0xfc00) === 0xdc00) {
                points.push(0x10000 + ((first & 0x3ff) << 10) + (second & 0x3ff))
                index++
                continue
            }
        }
        points.push(first)
    }
    return points
}

const ucs2 = { encode, decode }
export = ucs2
