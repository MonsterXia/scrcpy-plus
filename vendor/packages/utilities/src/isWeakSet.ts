// SPDX-License-Identifier: MIT
import objToStr = require('./objToStr')

function isWeakSet(val: any): boolean {
  return objToStr(val) === '[object WeakSet]'
}

export = isWeakSet
