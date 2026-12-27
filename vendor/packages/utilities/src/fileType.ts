// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.5.1
 */

import mime = require('./mime')
import type = require('./type')

type Match = { ext: string; mime: string }
type Signature = [ext: string, magic: number[] | ((input: Uint8Array) => boolean), offset?: number]

function startsAt(input: Uint8Array, magic: number[], offset = 0): boolean {
    for (let i = 0; i < magic.length; i++) {
        if (input[offset + i] !== magic[i]) return false
    }
    return true
}

const signatures: Signature[] = [
    ['jpg', [0xff, 0xd8, 0xff]],
    ['png', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
    ['gif', [0x47, 0x49, 0x46]],
    ['webp', [0x57, 0x45, 0x42, 0x50], 8],
    ['bmp', [0x42, 0x4d]],
    ['gz', [0x1f, 0x8b, 0x08]],
    // The two ZIP signature suffix bytes are historically tested independently.
    ['zip', input => startsAt(input, [0x50, 0x4b]) &&
        (input[2] === 3 || input[2] === 5 || input[2] === 7) &&
        (input[3] === 4 || input[3] === 6 || input[3] === 8)],
    ['rar', input => startsAt(input, [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07]) &&
        (input[6] === 0 || input[6] === 1)],
    ['pdf', [0x25, 0x50, 0x44, 0x46]],
    ['exe', [0x4d, 0x5a]],
]

// The legacy public declaration refers to Node's global Buffer. The isolated
// Utilities compiler intentionally does not load Node ambient types.
// @ts-ignore Preserve the public Buffer overload without introducing Node globals here.
function fileType(input: Buffer | ArrayBuffer | Uint8Array): Match | undefined
function fileType(input: ArrayBuffer | Uint8Array): Match | undefined {
    const bytes = type(input) === 'uint8array'
        ? input as Uint8Array
        : new Uint8Array(input as ArrayBuffer)
    for (const [ext, magic, offset] of signatures) {
        const matches = typeof magic === 'function' ? magic(bytes) : startsAt(bytes, magic, offset)
        if (matches) return { ext, mime: mime(ext)! }
    }
    return undefined
}

export = fileType
