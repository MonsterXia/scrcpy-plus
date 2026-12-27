// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.1.0
 */

import base64 = require('./base64')
import bytesToStr = require('./bytesToStr')
import strToBytes = require('./strToBytes')

function swap(state: number[], left: number, right: number): void {
    const saved = state[left]
    state[left] = state[right]
    state[right] = saved
}

function transform(key: number[], input: number[]): number[] {
    const state: number[] = []
    for (let i = 0; i < 256; i++) state[i] = i
    let cursor = 0
    for (let i = 0; i < 256; i++) {
        // Keep ordinary array indexing and modulo here. In particular an
        // empty key follows the old NaN/coercion path instead of throwing.
        cursor = (cursor + state[i] + key[i % key.length]) % 256
        swap(state, i, cursor)
    }

    const output: number[] = []
    cursor = 0
    let position = 0
    for (let i = 0, length = input.length; i < length; i++) {
        position = (position + 1) % 256
        cursor = (cursor + state[position]) % 256
        swap(state, position, cursor)
        output.push(input[i] ^ state[(state[position] + state[cursor]) % 256])
    }
    return output
}

const rc4 = {
    encrypt(key: string, str: string): string {
        return base64.encode(transform(strToBytes(key), strToBytes(str)))
    },
    decrypt(key: string, str: string): string {
        return bytesToStr(transform(strToBytes(key), base64.decode(str)))
    },
}

export = rc4
