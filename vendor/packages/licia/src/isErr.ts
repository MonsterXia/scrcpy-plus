// SPDX-License-Identifier: MIT
import objToStr = require('./objToStr')

function isErr(val: any): val is Error {
  const tag = objToStr(val)
  return tag === '[object Error]' || tag === '[object DOMException]' || val instanceof Error
}

export = isErr
