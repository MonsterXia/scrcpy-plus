// SPDX-License-Identifier: MIT
/* module
 * env: all
 */

import isArr = require('./isArr')
import isFinite = require('./isFinite')
import isNaN = require('./isNaN')
import isStr = require('./isStr')

const commas = /,/g

function isNumeric(value: any): boolean {
  const candidate = isStr(value) ? value.replace(commas, '') : value
  if (isNaN(parseFloat(candidate))) return false
  // Check the array tag last; the native and compatibility checks can differ.
  return isFinite(candidate) && !isArr(candidate)
}

export = isNumeric
