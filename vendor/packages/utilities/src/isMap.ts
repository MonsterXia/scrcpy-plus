// SPDX-License-Identifier: MIT
import objToStr = require('./objToStr')

function isMap(val: any): boolean {
  return objToStr(val) === '[object Map]'
}

export = isMap
