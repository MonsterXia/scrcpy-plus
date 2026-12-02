// SPDX-License-Identifier: MIT
import objToStr = require('./objToStr')

function isDate(val: any): boolean {
  return objToStr(val) === '[object Date]'
}

export = isDate
