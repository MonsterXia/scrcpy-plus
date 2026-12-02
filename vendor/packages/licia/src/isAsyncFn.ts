// SPDX-License-Identifier: MIT
import objToStr = require('./objToStr')

function isAsyncFn(val: any): boolean {
  return objToStr(val) === '[object AsyncFunction]'
}

export = isAsyncFn
