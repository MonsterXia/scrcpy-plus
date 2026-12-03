// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.1.0
 */

import bytesToWords = require('./bytesToWords')
import hex = require('./hex')
import isArr = require('./isArr')
import isNode = require('./isNode')
import isStr = require('./isStr')
import strToBytes = require('./strToBytes')
import wordsToBytes = require('./wordsToBytes')

type Message = string | number[] | Uint8Array
declare const Buffer: { from(bytes: number[]): Uint8Array }

// MD5's 64 additive constants and its four per-round rotation schedules.
const constants = [
    0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501,
    0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821,
    0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa, 0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
    0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed, 0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a,
    0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
    0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
    0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
    0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1, 0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391,
]
const rotations = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21]

function swapEndian(word: number): number {
    return ((word >>> 24) | ((word >>> 8) & 0xff00) | ((word << 8) & 0xff0000) | (word << 24))
}

function browserDigest(msg: Message): string {
    const bytes = isStr(msg) ? strToBytes(msg) : msg
    // bytesToWords also accepts typed arrays at runtime. Keep its packing of
    // plain numbers, including values outside the byte range.
    const words = bytesToWords(bytes as number[])
    for (let i = 0; i < words.length; i++) words[i] = swapEndian(words[i])
    const bits = bytes.length * 8
    words[bits >>> 5] |= 0x80 << (bits % 32)
    words[(((bits + 64) >>> 9) << 4) + 14] = bits

    let h0 = 0x67452301
    let h1 = 0xefcdab89
    let h2 = 0x98badcfe
    let h3 = 0x10325476
    for (let block = 0; block < words.length; block += 16) {
        let a = h0
        let b = h1
        let c = h2
        let d = h3
        for (let step = 0; step < 64; step++) {
            const round = step >>> 4
            let mix: number
            let index: number
            switch (round) {
                case 0: mix = (b & c) | (~b & d); index = step; break
                case 1: mix = (b & d) | (c & ~d); index = 5 * step + 1; break
                case 2: mix = b ^ c ^ d; index = 3 * step + 5; break
                default: mix = c ^ (b | ~d); index = 7 * step
            }
            const shift = rotations[round * 4 + (step & 3)]
            const sum = (a + mix + (words[block + (index & 15)] | 0) + constants[step]) | 0
            const rotated = (sum << shift) | (sum >>> (32 - shift))
            a = d
            d = c
            c = b
            b = (b + rotated) | 0
        }
        h0 = (h0 + a) | 0
        h1 = (h1 + b) | 0
        h2 = (h2 + c) | 0
        h3 = (h3 + d) | 0
    }
    return hex.encode(wordsToBytes([swapEndian(h0), swapEndian(h1), swapEndian(h2), swapEndian(h3)]))
}

let md5: (msg: Message) => string = browserDigest
if (isNode) {
    const crypto = eval('require')('crypto') as {
        createHash(name: string): { update(input: string | Uint8Array): void; digest(encoding: 'hex'): string }
    }
    md5 = function (msg) {
        const input = isArr(msg) ? Buffer.from(msg) : msg
        const hash = crypto.createHash('md5')
        hash.update(input)
        return hash.digest('hex')
    }
}

export = md5
