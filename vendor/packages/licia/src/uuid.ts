// SPDX-License-Identifier: MIT
import randomBytes = require('./randomBytes')

const hex: string[] = []
for (let value = 0; value < 256; value++) hex.push((0x100 | value).toString(16).slice(1))

function uuid(): string {
    const bytes = randomBytes(16)
    bytes[6] = 0x40 | (bytes[6] & 0xf)
    bytes[8] = 0x80 | (bytes[8] & 0x3f)
    let output = ''
    for (let index = 0; index < 16; index++) {
        if (index === 4 || index === 6 || index === 8 || index === 10) output += '-'
        output += hex[bytes[index]]
    }
    return output
}

export = uuid
