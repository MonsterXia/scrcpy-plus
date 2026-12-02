// SPDX-License-Identifier: MIT
import repeat = require('./repeat')
import toStr = require('./toStr')

function pad(str: string, len: number, chars?: string): string {
    const text = toStr(str)
    const length = text.length
    if (!(length < len)) return text

    // Use identical buffers on both sides, then crop their center. With a
    // multi-unit pattern this differs from padding to two independent lengths.
    const side = repeat(chars || ' ', Math.ceil((len - length) / 2))
    const padded = side + text + side
    return padded.substr(Math.ceil((padded.length - len) / 2), len)
}

export = pad
