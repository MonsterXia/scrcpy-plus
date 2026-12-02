// SPDX-License-Identifier: MIT
import objToStr = require('./objToStr')

function isArrBuffer(val: any): val is ArrayBuffer {
  return objToStr(val) === '[object ArrayBuffer]'
}

export = isArrBuffer
