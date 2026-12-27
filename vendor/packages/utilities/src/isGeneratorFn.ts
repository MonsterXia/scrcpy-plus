// SPDX-License-Identifier: MIT
import objToStr = require('./objToStr')

function isGeneratorFn(val: any): boolean {
  return objToStr(val) === '[object GeneratorFunction]'
}

export = isGeneratorFn
