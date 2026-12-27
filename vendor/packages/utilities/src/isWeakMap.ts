// SPDX-License-Identifier: MIT
import objToStr = require('./objToStr')

function isWeakMap(val: any): boolean {
  return objToStr(val) === '[object WeakMap]'
}

export = isWeakMap
