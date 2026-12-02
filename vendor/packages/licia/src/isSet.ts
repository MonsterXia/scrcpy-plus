// SPDX-License-Identifier: MIT
import objToStr = require('./objToStr')

function isSet(val: any): boolean {
  return objToStr(val) === '[object Set]'
}

export = isSet
