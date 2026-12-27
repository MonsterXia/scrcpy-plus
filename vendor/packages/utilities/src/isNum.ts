// SPDX-License-Identifier: MIT
import objToStr = require('./objToStr')

function isNum(val: any): val is number {
  return objToStr(val) === '[object Number]'
}

export = isNum
