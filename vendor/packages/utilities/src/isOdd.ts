// SPDX-License-Identifier: MIT
/* module
 * env: all
 */

import isInt = require('./isInt')

function isOdd(value: number): boolean {
  return isInt(value) && value % 2 !== 0
}

export = isOdd
