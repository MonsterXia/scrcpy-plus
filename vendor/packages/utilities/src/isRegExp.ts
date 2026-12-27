// SPDX-License-Identifier: MIT
import objToStr = require('./objToStr')

function isRegExp(val: any): val is RegExp {
  return objToStr(val) === '[object RegExp]'
}

export = isRegExp
