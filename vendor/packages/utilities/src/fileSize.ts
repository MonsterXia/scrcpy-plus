// SPDX-License-Identifier: MIT
import isStr = require('./isStr')

const base = 1024
const units = { K: 1, M: 2, G: 3, T: 4 } as const
const suffixes = ['', 'K', 'M', 'G', 'T']
const sizeText = /^(\d+(?:\.\d+)?) *(K|M|G|T)?$/

function parseSize(text: string): number {
    const match = text.match(sizeText)
    if (!match) return 0
    const exponent = match[2] ? units[match[2] as keyof typeof units] : 0
    return Math.round(+match[1] * Math.pow(base, exponent))
}

function fileSize(bytes: number): string
function fileSize(size: string): number
function fileSize(value: number | string): string | number {
    if (isStr(value)) return parseSize(value)
    if (value <= 0) return '0'

    const exponent = Math.floor(Math.log(value) / Math.log(base))
    const suffix = suffixes[exponent]
    // Historical runtime result outside the supported byte range.
    const scaled = value / Math.pow(base, exponent)
    const rounded = +scaled.toFixed(2)
    return suffix === undefined ? NaN : rounded + suffix
}

export = fileSize
