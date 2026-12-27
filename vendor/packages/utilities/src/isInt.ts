// SPDX-License-Identifier: MIT
/* module
 * env: all
 */

import isNum = require('./isNum')

function isInt(value: any): boolean {
  // Unlike Number.isInteger, the Utilities number tag admits boxed numbers.
  return isNum(value) ? value % 1 === 0 : false
}

export = isInt
