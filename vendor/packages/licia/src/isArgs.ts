// SPDX-License-Identifier: MIT
import objToStr = require('./objToStr')

function isArgs(val: any): val is IArguments {
  return objToStr(val) === '[object Arguments]'
}

export = isArgs
