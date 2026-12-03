// SPDX-License-Identifier: MIT
import max = require('./max')
import toInt = require('./toInt')

function cmpVersion(v1: string, v2: string): number {
    const left = v1.split('.')
    const right = v2.split('.')
    const segments = max(left.length, right.length)
    let index = 0
    while (index < segments) {
        const a = toInt(left[index])
        const b = toInt(right[index++])
        if (a !== b) {
            if (a > b) return 1
            if (a < b) return -1
        }
    }
    return 0
}

export = cmpVersion
