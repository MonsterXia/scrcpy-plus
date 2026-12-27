// SPDX-License-Identifier: MIT
import objToStr = require('./objToStr')

function isFn(val: any): val is Function {
  const tag = objToStr(val)
  return tag === '[object Function]' || tag === '[object AsyncFunction]' || tag === '[object GeneratorFunction]'
}

export = isFn
