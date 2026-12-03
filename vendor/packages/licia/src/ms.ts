// SPDX-License-Identifier: MIT
import isStr = require('./isStr')
import toNum = require('./toNum')

const scales: Record<string, number> = { y: 31557600000, d: 86400000, h: 3600000, m: 60000, s: 1000, ms: 1 }
const units = ['y', 'd', 'h', 'm', 's']
const time = /^((?:\d+)?\.?\d+) *(s|m|h|d|y)?$/

function ms(str: string): number
function ms(num: number): string
function ms(value: string | number): number | string {
    if (isStr(value)) {
        const parsed = value.match(time)
        return parsed ? toNum(parsed[1]) * scales[parsed[2] || 'ms'] : 0
    }
    // Choose the unit before rounding; negative values always remain in ms.
    let unit = 'ms'
    for (const candidate of units) {
        if (value >= scales[candidate]) {
            unit = candidate
            break
        }
    }
    const rounded = +((value / scales[unit]).toFixed(2))
    return rounded + unit
}

export = ms
