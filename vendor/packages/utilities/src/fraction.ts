// SPDX-License-Identifier: MIT
import gcd = require('./gcd')
import precision = require('./precision')

const absolute = Math.abs
const power = Math.pow

function fraction(num: number): string {
    if (num === 0) return '0'
    // Do not round the scaled numerator: the original uses raw JS arithmetic.
    const scale = power(10, precision(num))
    const scaled = num * scale
    const divisor = absolute(gcd(scaled, scale))
    return `${scaled / divisor}/${scale / divisor}`
}

export = fraction
