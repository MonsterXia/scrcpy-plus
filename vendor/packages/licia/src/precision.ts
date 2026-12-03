// SPDX-License-Identifier: MIT
/* module
 * env: all
 */

// The legacy match captures a signed *single* exponent digit. Long exponents
// therefore use their first digit, not the complete exponent.
const exponentialPrefix = /^(-?\d?\.?\d+)e([+-]\d)+/

function precision(value: number): number {
  const match = value.toExponential().match(exponentialPrefix)!
  const coefficient = match[1]
  const exponent = parseInt(match[2], 10)
  const point = coefficient.indexOf('.')
  const fractionDigits = point === -1 ? 0 : coefficient.length - point - 1
  const digits = fractionDigits - exponent
  return digits < 0 ? 0 : digits
}

export = precision
