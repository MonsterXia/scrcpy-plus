// SPDX-License-Identifier: MIT
import has = require('./has')
import isArr = require('./isArr')
import isFn = require('./isFn')
import isObj = require('./isObj')

function isPlainObj(val: any): boolean {
  if (!isObj(val)) return false
  const constructor = val.constructor
  if (!isFn(constructor) || !has(constructor.prototype, 'isPrototypeOf')) return false
  return !isArr(val) && !isFn(val)
}

export = isPlainObj
