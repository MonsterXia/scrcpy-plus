// SPDX-License-Identifier: MIT
/* module
 * env: all
 */

import isNum = require('./isNum')

const { abs, max } = Math

function isClose(a: number, b: number, relTol?: number, absTol?: number): boolean {
  const relative = isNum(relTol) ? relTol : 1e-9
  const absolute = isNum(absTol) ? absTol : 0
  const distance = abs(a - b)
  const scale = max(abs(a), abs(b))
  return distance <= max(relative * scale, absolute)
}

export = isClose
