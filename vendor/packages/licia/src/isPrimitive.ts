// SPDX-License-Identifier: MIT
import isObj = require('./isObj')

function isPrimitive(val: any): boolean {
  return !isObj(val)
}

export = isPrimitive
