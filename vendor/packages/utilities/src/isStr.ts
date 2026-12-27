// SPDX-License-Identifier: MIT
import objToStr = require('./objToStr')

function isStr(val: any): val is string {
  return objToStr(val) === '[object String]'
}

export = isStr
