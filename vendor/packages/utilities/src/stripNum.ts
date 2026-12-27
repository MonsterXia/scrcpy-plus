// SPDX-License-Identifier: MIT
/* module
 * since: 1.15.0
 */
function stripNum(num: number, precision?: number): number
// Put the optional precision in a rest tuple to preserve the JS arity of one.
function stripNum(num: number, ...options: [precision?: number]): number {
    const [precision = 12] = options
    // toPrecision rounds significant digits and defines the accepted range.
    const rounded = num.toPrecision(precision)
    return parseFloat(rounded)
}

export = stripNum
