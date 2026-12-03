// SPDX-License-Identifier: MIT
import ucs2 = require('./ucs2')

const unit = String.fromCharCode

function encode(str: string): string {
    let bytes = ''
    for (const point of ucs2.decode(str)) {
        if (point <= 0x7f) {
            bytes += unit(point)
        } else if (point <= 0x7ff) {
            bytes += unit(0xc0 | (point >>> 6), 0x80 | (point & 0x3f))
        } else if (point <= 0xffff) {
            bytes += unit(0xe0 | (point >>> 12), 0x80 | ((point >>> 6) & 0x3f), 0x80 | (point & 0x3f))
        } else {
            bytes += unit(0xf0 | (point >>> 18), 0x80 | ((point >>> 12) & 0x3f),
                0x80 | ((point >>> 6) & 0x3f), 0x80 | (point & 0x3f))
        }
    }
    return bytes
}

type Sequence = { remaining: number; point: number; min: number; max: number }
function lead(byte: number): Sequence | undefined {
    if ((byte & 0xe0) === 0xc0) return { remaining: 1, point: byte & 0x1f, min: 0x80, max: 0xbf }
    if ((byte & 0xf0) === 0xe0) return { remaining: 2, point: byte & 0xf,
        min: byte === 0xe0 ? 0xa0 : 0x80, max: byte === 0xed ? 0x9f : 0xbf }
    if ((byte & 0xf8) === 0xf0) return { remaining: 3, point: byte & 7,
        min: byte === 0xf0 ? 0x90 : 0x80, max: byte === 0xf4 ? 0x8f : 0xbf }
}

function decode(str: string, safe?: boolean): string {
    // This API uses a binary string, not Uint8Array. Historical malformed-byte
    // recovery keeps the leading unit and restarts at the following one.
    const bytes = ucs2.decode(str)
    const points: number[] = []
    for (let index = 0; index < bytes.length;) {
        const first = bytes[index++]
        if ((first & 0x80) === 0) {
            points.push(first)
            continue
        }
        const sequence = lead(first)
        if (!sequence) {
            if (!safe) throw new Error('Invalid UTF-8 detected')
            points.push(first)
            continue
        }
        let { remaining, point, min, max } = sequence
        let continuation = index
        while (remaining > 0) {
            if (continuation === bytes.length) {
                if (!safe) throw new Error('Invalid byte index')
                break
            }
            const byte = bytes[continuation++]
            if (byte < min || byte > max) {
                if (!safe) throw new Error('Invalid continuation byte')
                break
            }
            point = (point << 6) | (byte & 0x3f)
            min = 0x80
            max = 0xbf
            remaining--
        }
        if (remaining === 0) {
            points.push(point)
            index = continuation
        } else {
            points.push(first)
        }
    }
    return ucs2.encode(points)
}

const utf8 = { encode, decode }
export = utf8
