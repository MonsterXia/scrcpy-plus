// SPDX-License-Identifier: MIT
/* module
 * env: all
 */

function isLeapYear(year: number): boolean {
  if (year % 400 === 0) return true
  if (year % 4 !== 0) return false
  return year % 100 !== 0
}

export = isLeapYear
