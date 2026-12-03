// SPDX-License-Identifier: MIT
/* module
 * env: all
 */

import toNum = require('./toNum')

function toInt(value: any): number {
  if (value === 0) return value // Preserve a primitive -0, not a converted one.
  if (!value) return 0

  const numeric = toNum(value)
  // Keeping subtraction instead of Math.trunc preserves the coercions of
  // boxed numbers as well as the NaN result for either infinity.
  const fraction = numeric % 1
  return numeric - fraction
}

export = toInt
