// SPDX-License-Identifier: MIT
import isFn = require('./isFn')
import isNum = require('./isNum')

function isArrLike(val: any): boolean {
  if (!val) return false
  const length = val.length
  return isNum(length) && length >= 0 && length <= 9007199254740991 && !isFn(val)
}

export = isArrLike
