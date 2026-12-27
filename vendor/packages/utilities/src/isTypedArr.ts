// SPDX-License-Identifier: MIT
import objToStr = require('./objToStr')

// This older API intentionally recognizes only the original numeric arrays.
const supported: Record<string, true> = {
    '[object Int8Array]': true,
    '[object Int16Array]': true,
    '[object Int32Array]': true,
    '[object Uint8Array]': true,
    '[object Uint8ClampedArray]': true,
    '[object Uint16Array]': true,
    '[object Uint32Array]': true,
    '[object Float32Array]': true,
    '[object Float64Array]': true,
}

function isTypedArr(val: any): boolean {
    return Boolean(supported[objToStr(val)])
}

export = isTypedArr
