// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.49.0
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

const constants = [0x5a827999, 0x6ed9eba1, 0x8f1bbcdc, 0xca62c1d6]

function rotate(word: number, shift: number): number {
    return (word << shift) | (word >>> (32 - shift))
}

function browserDigest(msg: Message): string {
    const bytes = isStr(msg) ? strToBytes(msg) : msg
    // The legacy packer handles either byte representation without coercing
    // the caller's plain number array into a Uint8Array first.
    const words = bytesToWords(bytes as number[])
    const bits = bytes.length * 8
    words[bits >> 5] |= 0x80 << (24 - (bits % 32))
    words[(((bits + 64) >> 9) << 4) + 15] = bits

    const state = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0]
    const schedule: number[] = new Array(80)
    for (let block = 0; block < words.length; block += 16) {
        for (let i = 0; i < 16; i++) schedule[i] = words[block + i] | 0
        for (let i = 16; i < 80; i++) {
            schedule[i] = rotate(schedule[i - 3] ^ schedule[i - 8] ^ schedule[i - 14] ^ schedule[i - 16], 1)
        }

        let [a, b, c, d, e] = state
        for (let round = 0; round < 4; round++) {
            const end = (round + 1) * 20
            for (let i = end - 20; i < end; i++) {
                let mix = b ^ c ^ d
                if (round === 0) mix = d ^ (b & (c ^ d))
                if (round === 2) mix = (b & c) | (d & (b | c))
                const next = (rotate(a, 5) + mix + e + constants[round] + schedule[i]) | 0
                e = d
                d = c
                c = rotate(b, 30)
                b = a
                a = next
            }
        }
        state[0] = (state[0] + a) | 0
        state[1] = (state[1] + b) | 0
        state[2] = (state[2] + c) | 0
        state[3] = (state[3] + d) | 0
        state[4] = (state[4] + e) | 0
    }
    return hex.encode(wordsToBytes(state))
}

let sha1: (msg: Message) => string = browserDigest
if (isNode) {
    const crypto = eval('require')('crypto') as {
        createHash(name: string): { update(input: string | Uint8Array): void; digest(encoding: 'hex'): string }
    }
    sha1 = function (msg) {
        const input = isArr(msg) ? Buffer.from(msg) : msg
        const hash = crypto.createHash('sha1')
        hash.update(input)
        return hash.digest('hex')
    }
}

export = sha1
